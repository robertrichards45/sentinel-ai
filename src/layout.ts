/**
 * Folding phones (iPhone Duo, Galaxy Z Fold): the screen changes size while Alice is open.
 *  - closed (cover screen): Alice shows her own compact "glance" screen
 *  - open (inner screen): a side rail, the screen you picked, and Talk always ready on the right
 * Every screen reads this hook, so the layout changes the moment the phone is folded or unfolded.
 */
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { innerLayout, isWide, splitWidths, isCoverShape, isFoldModel } from './layoutCore';
import { useSettings } from './hooks';
export { isWide, splitWidths, isCoverShape };

const androidModel = Platform.OS === 'android' ? String((Platform.constants as any)?.Model ?? '') : '';
export const knownFoldable = () => isFoldModel(androidModel);

export function useLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const s = useSettings();
  const wide = isWide(width, height);
  const foldable = !!s.foldable || knownFoldable() || isCoverShape(width, height);
  const cover = !wide && foldable;
  const inner = innerLayout(width, inset.left, inset.right, fontScale);
  return { width, height, wide, cover, foldable, inset, ...inner, split: wide && inner.split };
}
