type Review = Readonly<{ title: string; body: string; finish: (approved: boolean) => void }>;
let active: Review | null = null;
const listeners = new Set<() => void>();
function publish() { listeners.forEach(listener => listener()); }
export const actionReview = {
  get: () => active,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  request(title: string, body: string, valid: () => boolean) {
    return new Promise<boolean>(resolve => {
      if (active || !valid()) { resolve(false); return; }
      const finish = (approved: boolean) => {
        if (active !== request) return;
        clearInterval(timer);
        active = null;
        publish();
        resolve(approved && valid());
      };
      const request = { title, body, finish };
      const timer = setInterval(() => { if (!valid()) finish(false); }, 250);
      active = request;
      publish();
    });
  },
};
