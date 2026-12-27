import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../services/api';
import { useStyles, useTheme } from '../../theme';
import { Button, Header, Screen } from '../../components/ds';
import { vehicleProofDocType } from '../../components/formFields';
import { isValidVehicleNumber, normalizeVehicleNumber } from '../../data/suggestions';
import { VehicleFields, pickDocument } from '../onboarding/RiderSignup';

/** Settings → My Vehicle → Change. A different type or number is a new vehicle: its proof can be uploaded here
 * (optional, also later from My Vehicle) and is verified by the operations team. Not allowed mid-campaign (the server explains why). */
export default function ChangeVehicleScreen({ rider, onBack, onSaved }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const [f, setF] = useState({ vehicle_category: rider.vehicle_category || '', vehicle_type: rider.vehicle || '', vehicle_number: rider.vehicle_number || '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const number = f.vehicle_number.trim() ? normalizeVehicleNumber(f.vehicle_number) : '';
  const newVehicle = f.vehicle_category !== (rider.vehicle_category || '') || number !== (rider.vehicle_number || '');

  const save = async () => {
    if (!f.vehicle_category) return Alert.alert('Vehicle', 'Select your vehicle type.');
    if (f.vehicle_number.trim() && !isValidVehicleNumber(f.vehicle_number))
      return Alert.alert('Number plate', 'Check the number plate, e.g. HR26DK8337, or leave it empty.');
    setBusy(true);
    try {
      await mobileApi.changeVehicle({ vehicle_category: f.vehicle_category, vehicle_type: f.vehicle_type.trim() || null, vehicle_number: number || null });
      if (newVehicle && file) {
        try {
          await mobileApi.uploadDocument(vehicleProofDocType(f.vehicle_category), file);
        } catch (err) {
          Alert.alert('Upload again', `Your vehicle was updated, but the proof didn't upload (${err.message}). Upload it from My Vehicle.`);
          return onSaved();
        }
      }
      Alert.alert(
        'Vehicle updated',
        !newVehicle
          ? 'Your vehicle details were saved.'
          : file
          ? 'Your new vehicle proof has been sent to the operations team for verification.'
          : 'Your new vehicle was saved. You can upload its RC or purchase bill later from My Vehicle.'
      );
      onSaved();
    } catch (err) {
      Alert.alert('Could not change vehicle', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
      <Screen footer={<Button label={newVehicle ? 'Save New Vehicle' : 'Save'} onPress={save} loading={busy} />}>
        <Header onBack={onBack} title="Change Vehicle" />
        <View style={s.note}>
          <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
          <Text style={s.noteText}>
            Your vehicle type decides which campaigns you can join. You can add its RC or purchase bill now or later; the operations team verifies it.
            You can't switch vehicle during a campaign or while a join request is waiting.
          </Text>
        </View>
        <VehicleFields value={f} onChange={(patch) => setF((p) => ({ ...p, ...patch }))} file={file} proofRequired={false} proofOptional={newVehicle} onPickFile={async () => {
          const a = await pickDocument();
          if (a) setFile(a);
        }} />
      </Screen>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    note: { flexDirection: 'row', gap: 10, backgroundColor: c.primarySoft, borderRadius: 14, padding: 12, marginBottom: 18 },
    noteText: { flex: 1, fontSize: 13, lineHeight: 19, color: c.text },
  });
