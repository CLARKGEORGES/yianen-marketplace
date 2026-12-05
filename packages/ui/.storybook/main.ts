import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-docs'],
  framework: { name: '@storybook/react-vite', options: {} },
  core: { disableTelemetry: true },
  async viteFinal(config) {
    const { default: tailwindcss } = await import('@tailwindcss/vite');
    config.plugins = [...(config.plugins ?? []), tailwindcss()];
    // Packages internes compilés en CommonJS : pré-transformés pour le navigateur
    config.optimizeDeps = { ...config.optimizeDeps, include: [...(config.optimizeDeps?.include ?? []), '@yianen/utils', '@yianen/domain'] };
    config.build = { ...config.build, commonjsOptions: { ...config.build?.commonjsOptions, include: [/node_modules/, /packages\/(utils|domain)\/dist/] } };
    return config;
  },
};
export default config;
