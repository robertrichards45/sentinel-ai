import { useEffect, useSyncExternalStore } from 'react';
import { Keyboard, Modal, ScrollView, Text, View } from 'react-native';
import { actionReview } from '../actionReview';
import { Btn, C, S } from '../ui';

export function ActionReview() {
  const review = useSyncExternalStore(actionReview.subscribe, actionReview.get, actionReview.get);
  useEffect(() => { if (review) Keyboard.dismiss(); }, [review]);
  if (!review) return null;
  return (
    <Modal transparent animationType="fade" onRequestClose={() => review.finish(false)}>
      <View accessibilityViewIsModal style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: '#05050bcc' }}>
        <View style={{ width: '100%', maxWidth: 520, maxHeight: '84%', padding: 20, gap: 16, borderRadius: 24,
          backgroundColor: C.surfaceRaised, borderColor: C.focusLine, borderWidth: 1 }}>
          <Text accessibilityRole="header" style={S.h2}>{review.title}</Text>
          <ScrollView style={{ flexGrow: 0 }}><Text selectable style={S.body}>{review.body}</Text></ScrollView>
          <View style={[S.row, { flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }]}>
            <Btn title="Cancel" kind="ghost" onPress={() => review.finish(false)} />
            <Btn title="Approve" kind="accent" onPress={() => review.finish(true)} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
