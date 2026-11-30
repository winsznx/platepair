import { useRegisterSW } from 'virtual:pwa-register/react';

/** The app shell is cached for offline use. A new version waits until the user chooses to reload. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-md border border-rule bg-paper px-4 py-3 shadow-lg md:bottom-6">
      <span className="text-sm">A new version of PlatePair is available.</span>
      <button className="btn btn-primary btn-sm" onClick={() => void updateServiceWorker(true)}>Reload</button>
    </div>
  );
}
