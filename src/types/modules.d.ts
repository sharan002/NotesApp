declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export const gfm: TurndownService.Plugin;
  export const tables: TurndownService.Plugin;
  export const strikethrough: TurndownService.Plugin;
  export const taskListItems: TurndownService.Plugin;
}

declare module '@mixmark-io/domino' {
  const domino: {
    createWindow(html?: string, address?: string): Window & typeof globalThis;
    createDocument(html?: string, force?: boolean): Document;
  };
  export default domino;
}
