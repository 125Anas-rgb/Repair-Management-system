/**
 * Claymorphism for big areas only (cards, panels, lists), the same look as the web app.
 * Text boxes, buttons and small chips stay flat.
 * boxShadow needs React Native's New Architecture, which Expo uses by default.
 */
export const clay = {
  backgroundColor: '#FFFFFF',
  borderWidth: 0,
  borderRadius: 22,
  boxShadow:
    '8px 10px 20px rgba(150, 120, 80, 0.14), -4px -4px 12px rgba(255, 255, 255, 0.9), inset -3px -4px 8px rgba(190, 160, 120, 0.10), inset 3px 3px 8px rgba(255, 255, 255, 0.95)',
};
