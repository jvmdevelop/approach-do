import { useRef, useState } from "react";
import { Linking, Platform, StatusBar as SystemBar, useColorScheme, View } from "react-native";
import { getLocales } from "expo-localization";
import { StatusBar } from "expo-status-bar";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { setReminders, type Reminder } from "./reminders";
import { gateway, html } from "./web/bundle";

type Message = { type: "open"; url: string } | { type: "reminders"; reminders: Reminder[] };

const language = JSON.stringify(getLocales()[0]?.languageTag ?? "ru");
const setup = `window.__MYDOC_LANGUAGE__ = ${language}; true;`;
const top = Platform.OS === "android" ? (SystemBar.currentHeight ?? 0) : 0;
const source = { html, baseUrl: `${gateway}/` };

function openLink(url: string) {
  if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => undefined);
}

function receive(event: WebViewMessageEvent) {
  let message: Message;
  try {
    message = JSON.parse(event.nativeEvent.data);
  } catch {
    return;
  }
  if (message.type === "open") openLink(message.url);
  if (message.type === "reminders" && Array.isArray(message.reminders)) setReminders(message.reminders);
}

export default function App() {
  const dark = useColorScheme() === "dark";
  const background = dark ? "#0b111c" : "#f4f6fa";
  const started = useRef(false);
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
        source={source}
        originWhitelist={["*"]}
        injectedJavaScriptBeforeContentLoaded={setup}
        onMessage={receive}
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
