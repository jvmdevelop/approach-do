OS := $(shell uname -s)
ifeq ($(OS),Darwin)
SDK_DEFAULT := $(HOME)/Library/Android/sdk
JAVA_DEFAULT := /Applications/Android Studio.app/Contents/jbr/Contents/Home
IP := $(shell ipconfig getifaddr en0 || ipconfig getifaddr en1)
else
SDK_DEFAULT := $(HOME)/Android/Sdk
JAVA_DEFAULT := /opt/android-studio/jbr
IP := $(shell ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
endif

SDK := $(or $(ANDROID_HOME),$(SDK_DEFAULT))
export ANDROID_HOME := $(SDK)
export NDK_HOME := $(or $(NDK_HOME),$(lastword $(sort $(wildcard $(SDK)/ndk/*))))
export JAVA_HOME := $(or $(JAVA_HOME),$(JAVA_DEFAULT))

NEXT = $(shell git tag -l "v*" --sort=-v:refname | head -1 | sed "s/^v//" | awk -F. '{ printf "%d.%d.%d", $$1, $$2, $$3 + 1 }')

GATEWAY ?= $(if $(IP),http://$(IP):8787)
TARGET ?= aarch64
KEYSTORE ?= $(HOME)/.android/debug.keystore
KEYPASS ?= android
TEAM ?= $(APPLE_DEVELOPMENT_TEAM)
APPLE := app/src-tauri/gen/apple
SIM_TARGET := $(if $(filter arm64,$(shell uname -m)),aarch64-sim,x86_64)

APKS := app/src-tauri/gen/android/app/build/outputs/apk/universal
SIGNER := $(lastword $(sort $(wildcard $(SDK)/build-tools/*)))/apksigner
ADB := $(SDK)/platform-tools/adb

.DEFAULT_GOAL := apk
.PHONY: apk debug install gateway dev test clean help check-gateway icons mac ios ios-sim ios-prepare check-mac release expo expo-link expo-publish

check-gateway:
	@test -n "$(GATEWAY)" || { echo "Нет сети, укажите адрес: make GATEWAY=http://<ip>:8787"; exit 1; }
	@echo "Шлюз: $(GATEWAY)"

app/node_modules: app/package.json app/pnpm-lock.yaml
	cd app && pnpm install --frozen-lockfile
	@touch $@

icons:
	@cp -r app/src-tauri/icons/android/. app/src-tauri/gen/android/app/src/main/res/

apk: check-gateway app/node_modules icons
	cd app && MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri android build --apk --target $(TARGET)
	@$(SIGNER) sign --ks $(KEYSTORE) --ks-pass pass:$(KEYPASS) --out mydoc.apk $(APKS)/release/app-universal-release-unsigned.apk
	@rm -f mydoc.apk.idsig
	@ls -lh mydoc.apk

debug: check-gateway app/node_modules icons
	cd app && MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri android build --debug --apk --target $(TARGET)
	cp $(APKS)/debug/app-universal-debug.apk mydoc-debug.apk
	@ls -lh mydoc-debug.apk

install: apk
	$(ADB) install -r mydoc.apk

check-mac:
	@test "$(OS)" = Darwin || { echo "Эта сборка работает только на macOS"; exit 1; }

mac: check-mac check-gateway app/node_modules
	rm -f app/src-tauri/target/release/bundle/dmg/*.dmg
	cd app && APPLE_SIGNING_IDENTITY="$${APPLE_SIGNING_IDENTITY:--}" MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri build --bundles dmg
	cp app/src-tauri/target/release/bundle/dmg/*.dmg mydoc.dmg
	@ls -lh mydoc.dmg

ios-prepare: check-mac check-gateway app/node_modules
	rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
	test -d $(APPLE) || (cd app && pnpm tauri ios init)
	cp app/src-tauri/icons/ios/*.png $(APPLE)/Assets.xcassets/AppIcon.appiconset/
	printf '%s' '$(GATEWAY)' > $(APPLE)/gateway.url
	rm -rf $(APPLE)/build

ios: ios-prepare
	@test -n "$(TEAM)" || { echo "Нужен Apple Team ID: make ios TEAM=XXXXXXXXXX"; exit 1; }
	cd app && APPLE_DEVELOPMENT_TEAM=$(TEAM) MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri ios build --export-method debugging
	find $(APPLE)/build -name '*.ipa' -exec cp {} mydoc.ipa \;
	@ls -lh mydoc.ipa

ios-sim: ios-prepare
	cd app && MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri ios build --target $(SIM_TARGET)
	id=$$(xcrun simctl list devices available | grep iPhone | grep -Eo '[0-9A-F-]{36}' | head -1); \
	bundle=$$(find $(APPLE)/build -name '*.app' -type d | head -1); \
	xcrun simctl bootstatus $$id -b && open -a Simulator && \
	xcrun simctl install $$id "$$bundle" && xcrun simctl launch $$id kz.mydoc.app

EXPO_GATEWAY ?= https://mydoc-gateway.onrender.com

expo/node_modules: expo/package.json expo/package-lock.json
	cd expo && npm ci
	@touch $@

expo/web/bundle.ts: FORCE app/node_modules expo/node_modules
	cd expo && GATEWAY=$(EXPO_GATEWAY) npm run -s bundle

FORCE:

expo: expo/web/bundle.ts
	cd expo && npx expo start --tunnel

expo-link: expo/web/bundle.ts
	cd expo && node link.mjs

expo-publish: expo/web/bundle.ts
	cd expo && npx eas-cli@latest update --branch production --environment production --message "$$(git log -1 --format=%s)"

gateway:
	cd gateway && cargo run --release

dev: check-gateway app/node_modules
	cd app && MYDOC_GATEWAY_URL=$(GATEWAY) pnpm tauri dev

test: app/node_modules
	cd gateway && cargo test
	cd app && pnpm build

release:
	@test "$$(git branch --show-current)" = master || { echo "Релиз делается из ветки master"; exit 1; }
	@test -z "$$(git status --porcelain)" || { echo "Есть незакоммиченные изменения"; exit 1; }
	@git fetch -q --tags origin
	@test "$$(git rev-parse HEAD)" = "$$(git rev-parse origin/master)" || { echo "Сначала git push (или git pull)"; exit 1; }
	@gh secret list | grep -q '^ANDROID_KEYSTORE' || { echo "Нет ключа подписи: base64 -w0 $(KEYSTORE) | gh secret set ANDROID_KEYSTORE"; exit 1; }
	@tag=v$(if $(V),$(V),$(NEXT)); git tag "$$tag" && git push -q origin "refs/tags/$$tag" && echo "Релиз $$tag собирается: $$(gh repo view --json url -q .url)/actions"

clean:
	rm -f mydoc.apk mydoc-debug.apk mydoc.dmg mydoc.ipa

help:
	@echo "make           релизный APK в ./mydoc.apk"
	@echo "make debug     отладочный APK в ./mydoc-debug.apk"
	@echo "make install   собрать и поставить на телефон по USB"
	@echo "make mac       приложение для macOS в ./mydoc.dmg (только на маке)"
	@echo "make ios       сборка для iPhone в ./mydoc.ipa: make ios TEAM=<Team ID> (только на маке)"
	@echo "make ios-sim   собрать и открыть в симуляторе iPhone (только на маке)"
	@echo "make expo      открыть на iPhone через Expo Go, пока включён компьютер"
	@echo "make expo-link собрать iPhone-версию для шлюза: ссылка exps://<шлюз>/expo"
	@echo "make expo-publish  опубликовать для Expo Go через EAS, нужен аккаунт Expo"
	@echo "make gateway   запустить шлюз на :8787"
	@echo "make dev       запустить desktop-версию"
	@echo "make test      тесты шлюза и проверка фронтенда"
	@echo "make release   выпустить версию на GitHub, свой номер: make release V=0.2.0"
	@echo "make clean     удалить сборки из корня"
	@echo "Адрес шлюза:   make GATEWAY=http://<ip>:8787"
