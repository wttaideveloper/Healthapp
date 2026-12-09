// react-dom 19 ships no type declarations and @types/react-dom is not a dependency of this app. The only react-dom API the app
// uses is createPortal, from src/components/filterModal.web.tsx (web only), so only that is declared here, with React's own types.
declare module "react-dom" {
  import type { ReactNode, ReactPortal } from "react";

  export function createPortal(
    children: ReactNode,
    container: Element | DocumentFragment,
    key?: string | null
  ): ReactPortal;
}
