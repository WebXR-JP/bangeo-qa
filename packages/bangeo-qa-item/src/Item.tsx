import type { ItemComponentProps } from '@xrift/world-components';
import { BangeoQAItem } from '@webxr-jp/bangeo-qa/xrift';

export const Item = (props: ItemComponentProps) => {
  return <BangeoQAItem {...props} />;
};
