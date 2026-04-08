import { Device } from '../types';

export const resolveIslandName = (deviceName: string): string => {
  const name = deviceName.toUpperCase();

  if (name.startsWith('FAC')) {
    return 'FAC工序';
  }

  if (name.startsWith('GLUE')) {
    return '涂胶工序';
  }

  if (name.startsWith('WELD')) {
    return '焊接工序';
  }

  return '通用工序';
};

export const groupDevicesByProcess = (devices: Device[] = []): Record<string, Device[]> => {
  return devices.reduce<Record<string, Device[]>>((groups, device) => {
    const key = resolveIslandName(device.deviceName);
    if (!groups[key]) {
      groups[key] = [];
    }
    groups[key].push(device);
    return groups;
  }, {});
};