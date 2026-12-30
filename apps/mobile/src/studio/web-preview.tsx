import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import {
  PREVIEW_READY,
  PREVIEW_SHOW,
  goMessage,
  marksMessage,
  type PreviewMessage,
  type PreviewSpot,
} from '@/app/studio-preview/preview-message';
import { Bone } from '~/ui/parts';
import {
  LISTEN,
  LOW,
  PREVIEW_URL,
  heardFrom,
  staysOnPreview,
  telling,
} from './preview-bridge';
import { usePreviewPayload } from './preview-payload';

/** How long the page has to say it is ready before the app draws its own. */
const READY_WITHIN_MS = 15_000;

/** The person's real page, drawn by the website from the draft as it is edited. */
export function WebPreview({
  editor,
  size,
  low = false,
  onFail,
}: {
  editor: StudioEditorModel;
  size: { w: number; h: number };
  /** A strip of the page, not a phone of it: smaller, and without the check's numbered marks. */
  low?: boolean;
  /** It can't be had: offline, switched off, or no answer. */
  onFail: () => void;
}) {
  const { spots, go, onShown } = editor;
  const payload = usePreviewPayload(editor);
  const frame = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const show = useMemo<PreviewMessage>(
    () => ({ type: PREVIEW_SHOW, payload }),
    [payload],
  );
  const spotsKey = JSON.stringify(spots);
  const marks = useMemo(
    () => marksMessage(JSON.parse(spotsKey) as PreviewSpot[], 1),
    [spotsKey],
  );
  const tell = (message: PreviewMessage) =>
    frame.current?.injectJavaScript(telling(message));

  // The page says when it is ready; from then on every change is told as it happens.
  useEffect(() => {
    if (ready) tell(show);
  }, [ready, show]);
  useEffect(() => {
    if (ready && !low) tell(marks);
  }, [ready, marks, low]);
  // "Show me": only a press made while this is on screen, and again if the page wasn't ready for it.
  const asked = useRef(go?.round ?? 0);
  const waiting = useRef<PreviewSpot | null>(null);
  useEffect(() => {
    if (go && go.round !== asked.current) {
      asked.current = go.round;
      waiting.current = go.spot;
    }
    if (ready && waiting.current) tell(goMessage(waiting.current));
  }, [ready, go]);

  const fail = useRef(onFail);
  useEffect(() => {
    fail.current = onFail;
  });
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => fail.current(), READY_WITHIN_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  return (
    <View style={{ width: size.w, height: size.h }}>
      <WebView<object>
        ref={frame}
        testID="studio-web-preview"
        source={{ uri: PREVIEW_URL }}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => staysOnPreview(url)}
        injectedJavaScriptBeforeContentLoaded={low ? LISTEN + LOW : LISTEN}
        // The owner's own photos answer only them.
        sharedCookiesEnabled
        onMessage={({ nativeEvent }) => {
          const heard = heardFrom(nativeEvent.url, nativeEvent.data);
          if (!heard) return;
          if (heard.type === PREVIEW_READY) {
            // A page that loaded again starts with nothing: tell it all once more.
            if (ready) {
              tell(show);
              if (!low) tell(marks);
            } else setReady(true);
            return;
          }
          waiting.current = null;
          onShown(heard.spot, heard.found);
        }}
        onError={onFail}
        onHttpError={onFail}
        onRenderProcessGone={onFail}
        onContentProcessDidTerminate={() => frame.current?.reload()}
        nestedScrollEnabled
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        style={styles.page}
      />
      {!ready && (
        <View style={[StyleSheet.absoluteFill, styles.wait]}>
          <Bone height={size.h * 0.38} on="sheet" />
          <Bone height={26} width="60%" on="sheet" />
          <Bone height={90} on="sheet" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#ffffff' },
  wait: { gap: 14, padding: 12, backgroundColor: '#ffffff' },
});
