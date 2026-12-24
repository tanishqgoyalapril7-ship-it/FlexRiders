import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const palettes = {
  light: {
    // FlexRiders 2026 redesign (Figma): navy #102A56, brand blue #1769FF, cool greys.
    background: '#F6F8FB',
    surface: '#FFFFFF',
    surfaceAlt: '#F1F4F8',
    border: '#E3E8F0',
    text: '#172033',
    textMuted: '#667085',
    textSubtle: '#98A2B3',
    primary: '#1769FF',
    primarySoft: '#EAF2FF',
    onPrimary: '#FFFFFF',
    hero: '#102A56',
    heroMuted: '#82ACFF',
    success: '#16A34A',
    successSoft: '#E9F8EE',
    warning: '#B45309',
    warningSoft: '#FFF5DF',
    danger: '#DC2626',
    dangerSoft: '#FEEBEB',
    statusBar: 'dark-content',
  },
  dark: {
    background: '#0A1324',
    surface: '#121D33',
    surfaceAlt: '#1A2740',
    border: '#24324D',
    text: '#F1F5F9',
    textMuted: '#94A3B8',
    textSubtle: '#64748B',
    primary: '#4D8DFF',
    primarySoft: 'rgba(77, 141, 255, 0.16)',
    onPrimary: '#FFFFFF',
    hero: '#102A56',
    heroMuted: '#82ACFF',
    success: '#22C55E',
    successSoft: 'rgba(34, 197, 94, 0.16)',
    warning: '#F59E0B',
    warningSoft: 'rgba(245, 158, 11, 0.16)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.16)',
    statusBar: 'light-content',
  },
};

const STORAGE_KEY = 'sr_theme_preference';
const PREFERENCES = ['system', 'light', 'dark'];

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState('system');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (PREFERENCES.includes(saved)) setPreferenceState(saved);
      })
      .catch(() => {});
  }, []);

  const setPreference = (value) => {
    setPreferenceState(value);
    AsyncStorage.setItem(STORAGE_KEY, value).catch(() => {});
  };

  const scheme = preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo(
    () => ({ colors: palettes[scheme], scheme, preference, setPreference }),
    [scheme, preference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

// Builds a StyleSheet from the active palette. `factory` must be defined at module level
// so the memoised styles are only rebuilt when the theme changes.
export function useStyles(factory) {
  const { colors } = useTheme();
  return useMemo(() => factory(colors), [colors, factory]);
}
