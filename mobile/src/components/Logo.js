import { Text, View } from 'react-native';
import { colors } from '../theme/colors';

export default function Logo() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
        <Text style={{ color: colors.white, fontSize: 20, fontWeight: '700' }}>Λ</Text>
      </View>
      <Text style={{ fontSize: 20, fontWeight: '600', color: colors.text }}>RepairTrack</Text>
    </View>
  );
}
