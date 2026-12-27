jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AddressFields, type AddressValue } from '../../components/address/AddressFields';
import { ThemeProvider } from '../../contexts/ThemeContext';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
function Form() {
  const [v, setV] = useState<AddressValue>({ address: '', city: '', state: '', zip: '', country: 'US' });
  return <AddressFields value={v} onChange={p => setV(x => ({ ...x, ...p }))} />;
}

it('changes the labels and keyboard with the country', () => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <Form />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  expect(screen.getByLabelText('ZIP').props.keyboardType).toBe('number-pad');
  fireEvent.press(screen.getByLabelText('Country, United States'));
  fireEvent.changeText(screen.getByLabelText('Search countries'), 'united k');
  fireEvent.press(screen.getByText('United Kingdom'));
  expect(screen.getByLabelText('Country, United Kingdom')).toBeTruthy();
  expect(screen.getByLabelText('County')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Postcode'), 'SW1A 1AA');
  expect(screen.getByLabelText('Postcode').props).toMatchObject({ value: 'SW1A 1AA', keyboardType: 'default' });
});
