import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { addressLabels } from '../../lib/countries';
import { Field } from '../ui';
import { CountryField } from './CountryField';

export interface AddressValue {
  address: string;
  city: string;
  state: string;
  country: string;
  zip?: string;
}

interface AddressFieldsProps {
  value: AddressValue;
  onChange: (patch: Partial<AddressValue>) => void;
  errors?: Partial<Record<keyof AddressValue, string>>;
  addressLabel?: string;
  /** Leaves the postal code out of short forms. */
  showPostal?: boolean;
}

/** Country, street, city, region and postal code, named the way that country names them. Used by every address form. */
export function AddressFields({ value, onChange, errors = {}, addressLabel = 'Street address', showPostal = true }: AddressFieldsProps) {
  const t = useTheme();
  const us = value.country === 'US';
  const labels = addressLabels(value.country);
  return (
    <View style={{ gap: t.space.sm }}>
      <CountryField value={value.country} onChange={country => onChange({ country })} />
      <Field label={addressLabel} value={value.address} onChangeText={address => onChange({ address })} maxLength={300} autoComplete="street-address" error={errors.address} />
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        <Field label="City" value={value.city} onChangeText={city => onChange({ city })} maxLength={100} autoCapitalize="words" autoComplete="postal-address-locality" containerStyle={{ flex: 1.4 }} error={errors.city} />
        <Field label={labels.region} value={value.state} onChangeText={state => onChange({ state })} maxLength={50} autoCapitalize={us ? 'characters' : 'words'} containerStyle={{ flex: 1 }} error={errors.state} />
      </View>
      {showPostal ? (
        <Field
          label={labels.postal}
          value={value.zip ?? ''}
          onChangeText={zip => onChange({ zip })}
          // Only US codes are all digits; most others mix in letters or spaces
          keyboardType={us ? 'number-pad' : 'default'}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={12}
          containerStyle={{ width: 160 }}
          error={errors.zip}
        />
      ) : null}
    </View>
  );
}
