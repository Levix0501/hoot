import { useLocalSearchParams } from 'expo-router'
import { Connect } from '../ui/connect'

/** Connects to a computer beside those the phone paired with, or anew to one of them. */
export default function ConnectPage() {
  const { address } = useLocalSearchParams<{ address?: string }>()
  return <Connect address={address} />
}
