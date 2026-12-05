import type { Preview } from '@storybook/react-vite';
import { Toaster, TooltipProvider } from '../src';
import '../stories/storybook.css';

const preview: Preview = {
  decorators: [
    (Story) => (
      <TooltipProvider>
        <Story />
        <Toaster />
      </TooltipProvider>
    ),
  ],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' }, // une violation d'accessibilité fait échouer la story
    options: { storySort: { order: ['Fondations', 'Primitives', 'Commerce', 'Espaces', 'Parcours'] } },
    backgrounds: { disable: true },
  },
};
export default preview;
