import { useRef, useState, type ComponentRef, type RefObject } from "react";
import { Linking, Platform, StatusBar as SystemBar, useColorScheme, View } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import { File, Paths } from "expo-file-system";
import { getLocales } from "expo-localization";
import * as Print from "expo-print";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { setReminders, type Reminder } from "./reminders";
import { gateway, html } from "./web/bundle";

type Message =
  | { type: "open"; url: string }
  | { type: "reminders"; reminders: Reminder[] }
  | { type: "vault"; id: number; op: "get" | "set" | "delete"; key: string; value?: string }
  | { type: "biometric"; id: number; op: "kind" | "check"; reason?: string; cancel?: string }
  | { type: "document"; id: number; html: string; title: string };

type Request = Extract<Message, { id: number }>;

const language = JSON.stringify(getLocales()[0]?.languageTag ?? "ru");
const setup = `window.__MYDOC_LANGUAGE__ = ${language}; true;`;
const top = Platform.OS === "android" ? (SystemBar.currentHeight ?? 0) : 0;
const source = { html, baseUrl: `${gateway}/` };

function openLink(url: string) {
  if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => undefined);
}

const VAULT_KEY = /^[A-Za-z0-9._-]{1,64}$/;
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

async function biometricKind() {
  const [hardware, enrolled, types] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
    LocalAuthentication.supportedAuthenticationTypesAsync(),
  ]);
  if (!hardware || !enrolled) return null;
  const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
  if (Platform.OS === "ios") {
    if (face) return inExpoGo ? null : "face";
    return finger ? "fingerprint" : null;
  }
  if (finger && !face) return "fingerprint";
  return types.length > 0 ? "biometric" : null;
}

async function shareDocument(html: string, title: string) {
  const { base64 } = await Print.printToFileAsync({ html, base64: true });
  if (!base64 || !(await Sharing.isAvailableAsync())) return false;
  const name = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "MyDoc";
  const file = new File(Paths.cache, `${name}.pdf`);
  file.create({ overwrite: true });
  await file.write(base64, { encoding: "base64" });
  await Sharing.shareAsync(file.uri, { UTI: "com.adobe.pdf", mimeType: "application/pdf", dialogTitle: title });
  return true;
}

async function answer(request: Request): Promise<unknown> {
  if (request.type === "document") return shareDocument(String(request.html), String(request.title));
  if (request.type === "vault") {
    if (!VAULT_KEY.test(request.key)) throw new Error("bad key");
    if (request.op === "get") return SecureStore.getItemAsync(request.key);
    if (request.op === "set") return SecureStore.setItemAsync(request.key, String(request.value ?? ""));
    return SecureStore.deleteItemAsync(request.key);
  }
  if (request.op === "kind") return biometricKind();
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: request.reason,
    cancelLabel: request.cancel,
    disableDeviceFallback: true,
    fallbackLabel: "",
  });
  return result.success;
}

function receive(event: WebViewMessageEvent, web: RefObject<ComponentRef<typeof WebView> | null>) {
  let message: Message;
  try {
    message = JSON.parse(event.nativeEvent.data);
  } catch {
    return;
  }
  if (message.type === "open") openLink(message.url);
  if (message.type === "reminders" && Array.isArray(message.reminders)) setReminders(message.reminders);
  if ((message.type === "vault" || message.type === "biometric" || message.type === "document") && Number.isInteger(message.id)) {
    const id = message.id;
    void answer(message)
      .then((value) => ({ ok: true, value: value ?? null }))
      .catch((error: unknown) => ({ ok: false, error: String(error) }))
      .then((reply) => web.current?.injectJavaScript(`window.__MYDOC_REPLY__?.(${id}, ${JSON.stringify(reply)}); true;`));
  }
}

export default function App() {
  const dark = useColorScheme() === "dark";
  const background = dark ? "#0b111c" : "#f4f6fa";
  const started = useRef(false);
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [run, setRun] = useState(0);

  function restart() {
    started.current = false;
    setRun((value) => value + 1);
  }

  return (
    <View style={{ flex: 1, paddingTop: top, backgroundColor: background }}>
      <StatusBar style="auto" />
      <WebView
        key={run}
        ref={web}
        source={source}
        originWhitelist={["*"]}
        injectedJavaScriptBeforeContentLoaded={setup}
        onMessage={(event) => receive(event, web)}
        onLoadEnd={() => {
          started.current = true;
        }}
        onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
          if (!started.current || isTopFrame === false || url.startsWith(`${gateway}/`) || url.startsWith("about:")) return true;
          openLink(url);
          return false;
        }}
        onContentProcessDidTerminate={restart}
        onRenderProcessGone={restart}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        setSupportMultipleWindows={false}
        bounces={false}
        overScrollMode="never"
        style={{ flex: 1, backgroundColor: background }}
      />
    </View>
  );
}
