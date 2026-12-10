use std::{
    collections::HashMap,
    future::Future,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use serde_json::Value;
use tokio::sync::OnceCell;

struct Slot {
    created: Instant,
    ttl: Duration,
    cell: OnceCell<Value>,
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
        let slot = {
            let mut slots = self.slots.lock().expect("cache lock");
            let fresh = slots
                .get(&key)
                .filter(|slot| slot.created.elapsed() < slot.ttl)
                .cloned();
            match fresh {
                Some(slot) => slot,
                None => {
                    let slot = Arc::new(Slot {
                        created: Instant::now(),
                        ttl,
                        cell: OnceCell::new(),
                    });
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
    use std::sync::atomic::{AtomicUsize, Ordering};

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
}
