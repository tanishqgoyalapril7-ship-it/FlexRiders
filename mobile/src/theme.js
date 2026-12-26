import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// One clear blue on a cool white canvas, ink text and soft tinted status colours.
// Every screen reads these keys, so changing a value here restyles the whole app.
const palettes = {
  light: {
    background: '#F7FAFF',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF4FC',
    border: '#E6EEF9',
    text: '#0B1B33',
    textMuted: '#5B6B82',
    textSubtle: '#93A1B5',
    primary: '#087BEA',
    primaryDark: '#0667C7',
    primarySoft: '#E3F0FE',
    primaryFaint: '#F0F7FF',
    onPrimary: '#FFFFFF',
    hero: '#0667C7',
    heroLight: '#1A8CF5',
    heroMuted: '#CFE6FD',
    shadow: '#0B3A75',
    success: '#12B76A',
    successSoft: '#E7F8EF',
    warning: '#F79009',
    warningSoft: '#FEF4E6',
    danger: '#F04438',
    dangerSoft: '#FEECEB',
    statusBar: 'dark-content',
  },
  dark: {
    background: '#0A1426',
    surface: '#111E35',
    surfaceAlt: '#182842',
    border: '#22355A',
    text: '#F1F5FB',
    textMuted: '#A3B1C6',
    textSubtle: '#6E7F99',
    primary: '#3B9BF5',
    primaryDark: '#1A8CF5',
    primarySoft: 'rgba(59, 155, 245, 0.18)',
    primaryFaint: 'rgba(59, 155, 245, 0.08)',
    onPrimary: '#FFFFFF',
    hero: '#0B4F99',
    heroLight: '#1670CC',
    heroMuted: '#BFDDFD',
    shadow: '#000000',
    success: '#32D583',
    successSoft: 'rgba(50, 213, 131, 0.16)',
    warning: '#FDB022',
    warningSoft: 'rgba(253, 176, 34, 0.16)',
    danger: '#F97066',
    dangerSoft: 'rgba(249, 112, 102, 0.16)',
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
