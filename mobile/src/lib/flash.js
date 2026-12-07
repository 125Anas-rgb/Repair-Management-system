// A one-time message carried to the next screen, e.g. "Shop registered" after the
// sign-in state changes and the app switches to the dashboard by itself.
let message = null;

export const setFlash = (m) => {
  message = m;
};

export const takeFlash = () => {
  const m = message;
  message = null;
  return m;
};
