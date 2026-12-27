import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import { useEffect } from 'react'
import { startHoot } from '../state/hoot'
import { SessionButtons } from '../ui/header-buttons'
import { useMessages, useSystemLanguage } from '../ui/messages'
import { SessionTitle } from '../ui/tabs'
import { useColors } from '../ui/theme'

/** A session's header: its title (see `SessionTitle`), its issue's page, and a × that closes it. */
function sessionOptions({ route }: { route: { params?: object } }) {
  const { computer = '', session = '' } = (route.params ?? {}) as {
    computer?: string
    session?: string
  }
  return {
    headerTitle: () => <SessionTitle computer={computer} session={session} />,
    headerRight: () => <SessionButtons computer={computer} session={session} />,
  }
}

/** The computers under any page a link opens, as a pairing link the phone's camera opens. */
export const unstable_settings = { anchor: 'index' }

export default function Layout() {
  const t = useMessages()
  const colors = useColors()
  useSystemLanguage()
  useEffect(() => startHoot(), [])
  const base = colors.scheme === 'dark' ? DarkTheme : DefaultTheme
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.foreground,
      background: colors.background,
      card: colors.background,
      text: colors.foreground,
      border: colors.border,
    },
  }
  return (
    <ThemeProvider value={theme}>
      <Stack
        screenOptions={{
          // On every screen, as Android takes a screen without one to be dark.
          statusBarStyle: colors.scheme === 'dark' ? 'light' : 'dark',
          // A bar of its own color: on iOS 26 the system bar is otherwise see-through, with
          // screens under it, and a terminal's top rows would be hidden.
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontSize: 16, fontWeight: '600' },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: '' }} />
        <Stack.Screen name="[computer]/[session]" options={sessionOptions} />
        <Stack.Screen name="connect" options={{ title: '' }} />
        <Stack.Screen
          name="scan"
          options={{
            presentation: 'fullScreenModal',
            headerShown: false,
            statusBarStyle: 'light',
          }}
        />
        <Stack.Screen
          name="pair"
          options={{ presentation: 'modal', title: t.computers.addComputerButton }}
        />
        <Stack.Screen name="[computer]/new" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="[computer]/new-issue" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="[computer]/issue/[issue]" options={{ title: '' }} />
        <Stack.Screen name="[computer]/writer" options={{ title: '' }} />
      </Stack>
    </ThemeProvider>
  )
}
