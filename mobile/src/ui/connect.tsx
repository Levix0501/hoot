import { useCameraPermissions } from 'expo-camera'
import { router } from 'expo-router'
import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMessages } from './messages'
import { OtherWayButton, PillButton } from './pairing'
import { PairingPicture } from './pairing-picture'
import { useColors } from './theme'

/** The least height of the window that has room for the picture: less is a phone on its side. */
const PICTURE_MIN_HEIGHT = 600

/**
 * How the phone connects to a computer: where the computer shows its QR
 * code, the scanner for it, and the other ways, with `address` filled in
 * where the computer was paired before.
 */
export function Connect({ address }: { address?: string }) {
  const t = useMessages()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [, requestPermission, getPermission] = useCameraPermissions()

  /** The system asks for the camera once; from then on, it is let in the phone's settings. */
  const scan = async () => {
    const { canAskAgain } = await getPermission()
    const { granted } = await requestPermission()
    if (granted) router.navigate('/scan')
    else if (!canAskAgain) void Linking.openSettings()
  }

  return (
    <ScrollView
      alwaysBounceVertical={false}
      contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 4 }]}
    >
      <View style={styles.middle}>
        <Image
          source={require('../../assets/owl.png')}
          style={styles.owl}
          tintColor={colors.foreground}
        />
        <Text style={[styles.where, { color: colors.foreground }]}>{t.phone.whereToPair}</Text>
        {height >= PICTURE_MIN_HEIGHT && <PairingPicture />}
      </View>
      <PillButton label={t.phone.scanQrCode} icon="scan-qr-code" onPress={() => void scan()} />
      <OtherWayButton
        label={t.phone.otherWays}
        onPress={() => router.navigate({ pathname: '/pair', params: { address } })}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    paddingHorizontal: 24,
  },
  middle: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  owl: { width: 60, height: 60 },
  where: {
    marginTop: 24,
    marginBottom: 32,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '600',
    textAlign: 'center',
  },
})
