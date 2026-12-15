import { useColorScheme } from 'react-native'

/** The desktop's colors (see `src/renderer/index.css`), as the phone shows them. */
export interface Colors {
  scheme: 'light' | 'dark'
  background: string
  foreground: string
  muted: string
  faint: string
  accent: string
  border: string
  field: string
  destructive: string
  ring: string
  /** The lights' colors (see `state-light.tsx`). */
  idle: string
  waiting: string
  error: string
  done: string
  offline: string
}

const light: Colors = {
  scheme: 'light',
  background: '#ffffff',
  foreground: '#1a1c1f',
  muted: 'rgba(26, 28, 31, 0.5)',
  faint: 'rgba(26, 28, 31, 0.3)',
  accent: 'rgba(26, 28, 31, 0.053)',
  border: 'rgba(26, 28, 31, 0.078)',
  field: 'rgba(26, 28, 31, 0.04)',
  destructive: '#dc3b2f',
  ring: '#3d83f2',
  idle: '#00bc7d',
  waiting: '#fe9a00',
  error: '#fb2c36',
  done: '#339cff',
  offline: 'rgba(26, 28, 31, 0.25)',
}

const dark: Colors = {
  scheme: 'dark',
  background: '#181818',
  foreground: '#ffffff',
  muted: 'rgba(255, 255, 255, 0.5)',
  faint: 'rgba(255, 255, 255, 0.3)',
  accent: 'rgba(255, 255, 255, 0.078)',
  border: 'rgba(255, 255, 255, 0.084)',
  field: 'rgba(255, 255, 255, 0.06)',
  destructive: '#f47272',
  ring: '#3d83f2',
  idle: '#00bc7d',
  waiting: '#fe9a00',
  error: '#fb2c36',
  done: '#339cff',
  offline: 'rgba(255, 255, 255, 0.25)',
}

export function useColors(): Colors {
  return useColorScheme() === 'light' ? light : dark
}
