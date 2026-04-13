type BluetoothServiceUUID = number | string
type BluetoothCharacteristicUUID = number | string

interface BluetoothRemoteGATTCharacteristic extends EventTarget {
  value?: DataView | null
  writeValue(value: BufferSource): Promise<void>
  writeValueWithoutResponse?(value: BufferSource): Promise<void>
  startNotifications(): Promise<BluetoothRemoteGATTCharacteristic>
}

interface BluetoothRemoteGATTService {
  getCharacteristic(
    characteristic: BluetoothCharacteristicUUID
  ): Promise<BluetoothRemoteGATTCharacteristic>
}

interface BluetoothRemoteGATTServer {
  connect(): Promise<BluetoothRemoteGATTServer>
  getPrimaryService(service: BluetoothServiceUUID): Promise<BluetoothRemoteGATTService>
}

interface BluetoothDevice extends EventTarget {
  gatt?: BluetoothRemoteGATTServer | null
}

interface RequestDeviceFilter {
  name?: string
}

interface RequestDeviceOptions {
  filters?: RequestDeviceFilter[]
  optionalServices?: BluetoothServiceUUID[]
}

interface Bluetooth {
  requestDevice(options?: RequestDeviceOptions): Promise<BluetoothDevice>
}

interface Navigator {
  bluetooth: Bluetooth
}
