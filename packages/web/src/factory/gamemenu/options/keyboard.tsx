/** Options › Keyboard: how the keys of the command card are read. (The keys themselves, one day.) */
import { saveForcedLayout, useForcedLayout, useKeyLabels } from '../../keys';
import type { ChoiceSetting, OptionsSection } from '../types';

const layout: ChoiceSetting = {
  kind: 'choice', id: 'key-layout', label: 'Layout',
  use() {
    const forced = useForcedLayout(), keys = useKeyLabels();
    return {
      value: forced ?? 'auto',
      options: [{ value: 'auto', label: 'Auto' }, { value: 'azerty', label: 'AZERTY' }, { value: 'qwerty', label: 'QWERTY' }],
      set: (v) => saveForcedLayout(v === 'azerty' || v === 'qwerty' ? v : null),
      note: `The card's fifteen keys are where they are on the keyboard; this is what is printed on them. ${forced ? 'Set by you' : `Read as ${keys.name}`}: ${keys.labels.slice(0, 5).join(' ')}.`,
    };
  },
};

export const keyboard: OptionsSection = {
  id: 'keyboard', label: 'Keyboard', icon: 'key',
  groups: [{ id: 'card', title: 'Command card', settings: [layout] }],
};
