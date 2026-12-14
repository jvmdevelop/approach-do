use std::{
    collections::HashMap,
    future::Future,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use serde_json::Value;
use tokio::sync::OnceCell;

struct Slot {
    created: Instant,
    ttl: Duration,
    stale: Duration,
    refreshing: AtomicBool,
    cell: OnceCell<Value>,
}

impl Slot {
    fn new(ttl: Duration, stale: Duration, cell: OnceCell<Value>) -> Arc<Self> {
        Arc::new(Self {
            created: Instant::now(),
            ttl,
            stale,
            refreshing: AtomicBool::new(false),
            cell,
        })
    }

    fn is_fresh(&self) -> bool {
        self.created.elapsed() < self.ttl
    }

    fn is_expired(&self) -> bool {
        self.created.elapsed() >= self.ttl + self.stale
    }

    fn start_refresh(&self) -> bool {
        !self.refreshing.swap(true, Ordering::SeqCst)
    }
}

#[derive(Default)]
pub struct Cache {
    slots: Mutex<HashMap<String, Arc<Slot>>>,
}

impl Cache {
    pub async fn get_or_load<F, Fut, E>(&self, key: String, ttl: Duration, load: F) -> Result<Value, E>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<Value, E>>,
    {
        self.load(key, ttl, Duration::ZERO, load).await
    }

    pub async fn get_or_refresh<F, Fut, E>(
        self: &Arc<Self>,
        key: String,
        ttl: Duration,
        stale: Duration,
        load: F,
    ) -> Result<Value, E>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<Value, E>> + Send + 'static,
        E: Send,
    {
        let Some((slot, value)) = self.stale_value(&key) else {
            return self.load(key, ttl, stale, load).await;
        };
        if slot.start_refresh() {
            let cache = Arc::clone(self);
            let loading = load();
            tokio::spawn(crate::mydoc::in_background(async move {
                match loading.await {
                    Ok(value) => cache.replace(&key, &slot, Slot::new(ttl, stale, OnceCell::from(value))),
                    Err(_) => slot.refreshing.store(false, Ordering::SeqCst),
                }
            }));
        }
        Ok(value)
    }

    pub fn sweep(&self) {
        self.slots
            .lock()
            .expect("cache lock")
            .retain(|_, slot| !slot.is_expired());
    }

    async fn load<F, Fut, E>(&self, key: String, ttl: Duration, stale: Duration, load: F) -> Result<Value, E>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<Value, E>>,
    {
        let slot = {
            let mut slots = self.slots.lock().expect("cache lock");
            match slots.get(&key).filter(|slot| slot.is_fresh()) {
                Some(slot) => Arc::clone(slot),
                None => {
                    let slot = Slot::new(ttl, stale, OnceCell::new());
                    slots.insert(key.clone(), Arc::clone(&slot));
                    slot
                }
            }
        };
        let result = slot.cell.get_or_try_init(load).await.cloned();
        if result.is_err() {
            let mut slots = self.slots.lock().expect("cache lock");
            if slots.get(&key).is_some_and(|current| Arc::ptr_eq(current, &slot)) {
                slots.remove(&key);
            }
        }
        result
    }

    fn stale_value(&self, key: &str) -> Option<(Arc<Slot>, Value)> {
        let slots = self.slots.lock().expect("cache lock");
        let slot = slots.get(key).filter(|slot| !slot.is_fresh() && !slot.is_expired())?;
        Some((Arc::clone(slot), slot.cell.get()?.clone()))
    }

    fn replace(&self, key: &str, old: &Arc<Slot>, new: Arc<Slot>) {
        let mut slots = self.slots.lock().expect("cache lock");
        if slots.get(key).is_some_and(|current| Arc::ptr_eq(current, old)) {
            slots.insert(key.to_owned(), new);
        }
    }

    pub fn invalidate_prefix(&self, prefix: &str) {
        self.slots
            .lock()
            .expect("cache lock")
            .retain(|key, _| !key.starts_with(prefix));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    #[tokio::test]
    async fn concurrent_misses_load_once_and_errors_are_not_cached() {
        let cache = Arc::new(Cache::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let mut tasks = Vec::new();
        for _ in 0..5 {
            let cache = Arc::clone(&cache);
            let calls = Arc::clone(&calls);
            tasks.push(tokio::spawn(async move {
                cache
                    .get_or_load("k".into(), Duration::from_secs(60), || async move {
                        calls.fetch_add(1, Ordering::SeqCst);
                        tokio::time::sleep(Duration::from_millis(20)).await;
                        Ok::<_, ()>(Value::from(1))
                    })
                    .await
            }));
        }
        for task in tasks {
            assert_eq!(task.await.unwrap(), Ok(Value::from(1)));
        }
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        let failed = cache
            .get_or_load("e".into(), Duration::from_secs(60), || async {
                Err::<Value, _>("boom")
            })
            .await;
        assert!(failed.is_err());
        let ok = cache
            .get_or_load("e".into(), Duration::from_secs(60), || async {
                Ok::<_, &str>(Value::from(2))
            })
            .await;
        assert_eq!(ok, Ok(Value::from(2)));
    }

    async fn read(cache: &Arc<Cache>, value: u64, ttl: u64, stale: u64) -> Value {
        cache
            .get_or_refresh(
                "k".into(),
                Duration::from_millis(ttl),
                Duration::from_millis(stale),
                move || async move { Ok::<_, ()>(Value::from(value)) },
            )
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn stale_value_is_served_while_refreshing() {
        let cache = Arc::new(Cache::default());
        assert_eq!(read(&cache, 1, 0, 60_000).await, 1);
        assert_eq!(read(&cache, 2, 60_000, 60_000).await, 1);
        tokio::time::sleep(Duration::from_millis(30)).await;
        assert_eq!(read(&cache, 3, 60_000, 60_000).await, 2);
    }

    #[tokio::test]
    async fn refresh_does_not_restore_invalidated_value() {
        let cache = Arc::new(Cache::default());
        read(&cache, 1, 0, 60_000).await;
        read(&cache, 2, 60_000, 60_000).await;
        cache.invalidate_prefix("k");
        tokio::time::sleep(Duration::from_millis(30)).await;
        assert_eq!(read(&cache, 3, 60_000, 60_000).await, 3);
    }

    #[tokio::test]
    async fn sweep_drops_expired_values() {
        let cache = Arc::new(Cache::default());
        read(&cache, 1, 10, 0).await;
        cache.sweep();
        assert_eq!(cache.slots.lock().unwrap().len(), 1);
        tokio::time::sleep(Duration::from_millis(20)).await;
        cache.sweep();
        assert!(cache.slots.lock().unwrap().is_empty());
    }
}
