import { useEffect, useState } from 'react';

const MOBILE_QUERY = '(max-width: 767px)';
const STANDALONE_QUERY = '(display-mode: standalone)';

type StandaloneNavigator = Navigator & { standalone?: boolean };

function isCompactOrStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone =
    (window.navigator as StandaloneNavigator).standalone === true ||
    window.matchMedia(STANDALONE_QUERY).matches;
  return standalone || window.matchMedia(MOBILE_QUERY).matches;
}

/**
 * Selects the iPhone admin shell only on narrow viewports or when the app is
 * launched from the Home Screen. Desktop browser rendering is deliberately
 * left on the existing AdminDashboard component.
 */
export function useAdminShellMode(isAdminRoute: boolean): boolean {
  const [compact, setCompact] = useState(isCompactOrStandalone);

  useEffect(() => {
    const mobile = window.matchMedia(MOBILE_QUERY);
    const standalone = window.matchMedia(STANDALONE_QUERY);
    const update = () => setCompact(isCompactOrStandalone());

    mobile.addEventListener?.('change', update);
    standalone.addEventListener?.('change', update);
    update();

    return () => {
      mobile.removeEventListener?.('change', update);
      standalone.removeEventListener?.('change', update);
    };
  }, []);

  useEffect(() => {
    if (!isAdminRoute) return;
    const previousTitle = document.title;
    const applyTitle = () => {
      if (document.title !== 'CCJAOUHARA Admin') document.title = 'CCJAOUHARA Admin';
    };
    const titleNode = document.querySelector('title');
    applyTitle();
    const observer = titleNode
      ? new MutationObserver(applyTitle)
      : null;
    observer?.observe(titleNode, { childList: true, subtree: true, characterData: true });
    return () => {
      observer?.disconnect();
      document.title = previousTitle;
    };
  }, [isAdminRoute]);

  return isAdminRoute && compact;
}
