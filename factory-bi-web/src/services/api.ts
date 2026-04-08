import axios from 'axios';
import {
  Device,
  OverviewStats,
  DeviceTimeline,
  ParameterTrendData,
  WorkOrderSummary,
  IslandSummary,
  DeviceStatus,
  SystemSettings,
  WorkTimeSettings,
  IslandConfiguration,
  AvailableDevice,
  ProductionPlan
} from '../types';

// Helper function to convert PascalCase to camelCase
const toCamelCase = (str: string): string => {
  return str.charAt(0).toLowerCase() + str.slice(1);
};

// Recursively convert object keys from PascalCase to camelCase
const convertKeysToCamelCase = (obj: unknown): unknown => {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(convertKeysToCamelCase);
  }

  if (typeof obj === 'object') {
    const converted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      const camelKey = toCamelCase(key);
      converted[camelKey] = convertKeysToCamelCase(value);
    }
    return converted;
  }

  return obj;
};

const normalizeStatus = (status: string | undefined | null): DeviceStatus => {
  if (status === 'running' || status === 'waiting' || status === 'alarm' || status === 'no_data') {
    return status;
  }
  return 'no_data';
};

const normalizeStatusForStats = (status: string | undefined | null): 'running' | 'waiting' | 'alarm' | null => {
  if (status === 'running' || status === 'waiting' || status === 'alarm') {
    return status;
  }
  return null;
};

const toSafeNumber = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

const normalizeThreeStatusTotals = (source: Record<string, unknown> | undefined | null): { running: number; waiting: number; alarm: number } => {
  const normalized = { running: 0, waiting: 0, alarm: 0 };
  if (!source) {
    return normalized;
  }

  Object.entries(source).forEach(([rawStatus, rawValue]) => {
    const mappedStatus = normalizeStatusForStats(rawStatus);
    if (mappedStatus) {
      normalized[mappedStatus] += toSafeNumber(rawValue);
    }
  });
  return normalized;
};

const normalizeDevice = (device: Device): Device => ({
  ...device,
  status: normalizeStatus(device.status as unknown as string),
  statusText: normalizeStatus(device.statusText),
});

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
  },
});

// Request interceptor for logging
api.interceptors.request.use((config) => {
  console.log(`API Request: ${config.method?.toUpperCase()} ${config.url}`);
  return config;
});

// Response interceptor for error handling and key conversion
api.interceptors.response.use(
  (response) => {
    // Convert PascalCase keys to camelCase
    response.data = convertKeysToCamelCase(response.data);
    return response;
  },
  (error) => {
    console.error('API Error:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);

export const deviceApi = {
  // Get all devices (for filtering)
  getAllDevices: async (): Promise<Device[]> => {
    const response = await api.get('/devices/all');
    return (response.data as Device[]).map(normalizeDevice);
  },

  // Get filtered devices
  getDevices: async (params: {
    from?: string;
    to?: string;
    islandName?: string;
    status?: DeviceStatus;
    q?: string;
    deviceIds?: number[];
    includeParameters?: boolean;
  }): Promise<Device[]> => {
    // Convert deviceIds array to comma-separated string if provided
    const queryParams = {
      ...params,
      deviceIds: params.deviceIds?.join(','),
    };
    const response = await api.get('/devices', { params: queryParams });
    return (response.data as Device[]).map(normalizeDevice);
  },

  // Get device by ID
  getDevice: async (id: number, params: {
    from?: string;
    to?: string;
  }): Promise<Device> => {
    const response = await api.get(`/devices/${id}`, { params });
    return normalizeDevice(response.data as Device);
  },

  // Get device timeline
  getDeviceTimeline: async (id: number, params: {
    from?: string;
    to?: string;
    granularity?: string;
  }): Promise<DeviceTimeline> => {
    const response = await api.get(`/devices/${id}/timeline`, { params });
    const normalizedTimeline = (response.data.timeline ?? []).map((seg: any) => ({
      ...seg,
      status: normalizeStatus(seg.status),
    }));

    const normalizedSummary = normalizeThreeStatusTotals(response.data.summary ?? {});

    return {
      ...response.data,
      timeline: normalizedTimeline,
      summary: normalizedSummary,
    };
  },

  // Get parameter trend
  getParameterTrend: async (id: number, paramName: string, params: {
    from?: string;
    to?: string;
    interval?: string;
  }): Promise<ParameterTrendData> => {
    const response = await api.get(`/devices/${id}/params/${encodeURIComponent(paramName)}/trend`, { params });
    return response.data;
  },

  // Get work orders
  getWorkOrders: async (id: number, params: {
    from?: string;
    to?: string;
  }): Promise<WorkOrderSummary> => {
    const response = await api.get(`/devices/${id}/workorders`, { params });
    return response.data;
  },

  // Get OEE trend (last N days)
  getOEETrend: async (id: number, days: number = 7): Promise<{
    deviceId: number;
    deviceName: string;
    days: number;
    trend: { date: string; oee: number }[];
  }> => {
    const response = await api.get(`/devices/${id}/oee-trend`, { params: { days } });
    return response.data;
  },

  // Get status calendar for all devices
  getStatusCalendar: async (params?: {
    fromDate?: string;
    toDate?: string;
    days?: number;
  }): Promise<{
    devices: { deviceId: number; deviceName: string }[];
    dates: string[];
    data: { running: number; waiting: number; alarm: number }[][];
  }> => {
    const response = await api.get('/devices/status-calendar', { params });
    const normalizedData = (response.data.data ?? []).map((row: any[]) =>
      row.map((cell: Record<string, unknown> | undefined | null) => normalizeThreeStatusTotals(cell))
    );
    return {
      ...response.data,
      data: normalizedData,
    };
  },
};

export const statsApi = {
  // Get overview stats
  getOverview: async (params: {
    from?: string;
    to?: string;
    islandName?: string;
    status?: DeviceStatus;
    q?: string;
    deviceIds?: number[];
  }): Promise<OverviewStats> => {
    // Convert deviceIds array to comma-separated string if provided
    const queryParams = {
      ...params,
      deviceIds: params.deviceIds?.join(','),
    };
    const response = await api.get('/stats/overview', { params: queryParams });
    const top = (response.data.top ?? []).map((item: any) => ({
      ...item,
      status: normalizeStatus(item.status),
    }));
    // 显式提取 KPI 字段，设备数量取整，避免 normalizeThreeStatusTotals 错误累加非状态字段
    const rawKpi = response.data.kpi ?? {};
    const kpiRunning = Math.round(toSafeNumber(rawKpi.running));
    const kpiWaiting = Math.round(toSafeNumber(rawKpi.waiting));
    const kpiAlarm = Math.round(toSafeNumber(rawKpi.alarm));
    const kpi = {
      total: kpiRunning + kpiWaiting + kpiAlarm,
      running: kpiRunning,
      waiting: kpiWaiting,
      alarm: kpiAlarm,
      oeeAvg: toSafeNumber(rawKpi.oeeAvg),
      workOrderTotal: Math.round(toSafeNumber(rawKpi.workOrderTotal)),
    };
    // 显式提取岛屿统计字段，设备数量取整
    const islands = (response.data.islands ?? []).map((island: any) => {
      const r = Math.round(toSafeNumber(island.running));
      const w = Math.round(toSafeNumber(island.waiting));
      const a = Math.round(toSafeNumber(island.alarm));
      return {
        ...island,
        running: r,
        waiting: w,
        alarm: a,
        devices: r + w + a,
        avgOEE: toSafeNumber(island.avgOEE ?? island.avgOee),
      };
    });
    return {
      ...response.data,
      kpi,
      islands,
      top,
    };
  },

  // Get island summary
  getIslandSummary: async (islandName: string, params: {
    from?: string;
    to?: string;
  }): Promise<IslandSummary> => {
    const response = await api.get(`/stats/island/${encodeURIComponent(islandName)}`, { params });
    return response.data;
  },
};

export const islandApi = {
  // Get all islands
  getIslands: async (params: {
    from?: string;
    to?: string;
  }): Promise<IslandSummary[]> => {
    const response = await api.get('/islands', { params });
    return response.data;
  },

  // Get island by name
  getIsland: async (islandName: string, params: {
    from?: string;
    to?: string;
  }): Promise<IslandSummary> => {
    const response = await api.get(`/islands/${encodeURIComponent(islandName)}`, { params });
    return response.data;
  },

  // Get island devices
  getIslandDevices: async (islandName: string, params: {
    from?: string;
    to?: string;
    status?: DeviceStatus;
    q?: string;
  }): Promise<Device[]> => {
    const response = await api.get(`/islands/${encodeURIComponent(islandName)}/devices`, { params });
    return (response.data as Device[]).map(normalizeDevice);
  },
};

export const settingsApi = {
  // Get system settings
  getSystemSettings: async (): Promise<SystemSettings> => {
    const response = await api.get('/settings');
    return response.data;
  },

  // Get work time settings
  getWorkTimeSettings: async (): Promise<WorkTimeSettings> => {
    const response = await api.get('/settings/worktime');
    return response.data;
  },

  // Update work time settings
  updateWorkTimeSettings: async (settings: WorkTimeSettings): Promise<void> => {
    await api.put('/settings/worktime', settings);
  },

  // Get island configurations
  getIslandConfigurations: async (): Promise<IslandConfiguration[]> => {
    const response = await api.get('/settings/islands');
    return response.data;
  },

  // Update island configurations
  updateIslandConfigurations: async (islands: IslandConfiguration[]): Promise<void> => {
    await api.put('/settings/islands', islands);
  },

  // Create new island
  createIsland: async (island: any): Promise<IslandConfiguration> => {
    const response = await api.post('/settings/islands', island);
    return response.data;
  },

  // Update specific island
  updateIsland: async (id: number, island: any): Promise<IslandConfiguration> => {
    const response = await api.put(`/settings/islands/${id}`, island);
    return response.data;
  },

  // Delete island
  deleteIsland: async (id: number): Promise<void> => {
    await api.delete(`/settings/islands/${id}`);
  },

  // Bulk delete devices under an island
  bulkDeleteIslandDevices: async (id: number, payload?: { deviceIds?: number[]; hardDelete?: boolean }): Promise<{ deleted: number }> => {
    const response = await api.delete(`/settings/islands/${id}/devices`, { data: payload ?? {} });
    return response.data;
  },


  // Get available devices
  getAvailableDevices: async (): Promise<AvailableDevice[]> => {
    const response = await api.get('/settings/devices/available');
    return (response.data as AvailableDevice[]).map((item) => ({
      ...item,
      status: normalizeStatus(item.status),
    }));
  },

  // Initialize default settings
  initializeDefaultSettings: async (): Promise<void> => {
    await api.post('/settings/initialize');
  },

  // Database configuration
  getDatabaseConfig: async (): Promise<import('../types').DatabaseConfig> => {
    const res = await api.get('/settings/database');
    return res.data;
  },
  updateDatabaseConfig: async (config: import('../types').DatabaseConfig): Promise<void> => {
    await api.put('/settings/database', config);
  },
  testDatabaseConnection: async (config: import('../types').DatabaseConfig): Promise<{ success: boolean; message: string }> => {
    const res = await api.post('/settings/database/test', config);
    return res.data;
  },
  applyDatabaseConfig: async (config: import('../types').DatabaseConfig): Promise<{ success: boolean; message: string }> => {
    const res = await api.post('/settings/database/apply', config);
    return res.data;
  },
};

export const machineCatalogApi = {
  getAll: async (): Promise<import('../types').MachineCatalogItem[]> => {
    const res = await api.get('/machine-catalog');
    return res.data;
  },
  get: async (id: number): Promise<import('../types').MachineCatalogItem> => {
    const res = await api.get(`/machine-catalog/${id}`);
    return res.data;
  },
  create: async (payload: { id: number; name: string; groupId?: number | null; }): Promise<import('../types').MachineCatalogItem> => {
    const res = await api.post('/machine-catalog', payload);
    return res.data;
  },
  update: async (id: number, payload: { name: string; groupId?: number | null; }): Promise<import('../types').MachineCatalogItem> => {
    const res = await api.put(`/machine-catalog/${id}`, payload);
    return res.data;
  },
  delete: async (id: number): Promise<void> => {
    await api.delete(`/machine-catalog/${id}`);
  }
};

export const productionApi = {
  getByDate: async (date?: string): Promise<ProductionPlan[]> => {
    const response = await api.get('/production', { params: { date } });
    return response.data;
  },
  upsert: async (payload: { islandID: number; number: number; time: string; operator?: string }): Promise<ProductionPlan> => {
    const response = await api.post('/production', payload);
    return response.data;
  },
  bulkUpsert: async (payload: { operator?: string; items: Array<{ islandID: number; number: number; time: string }> }): Promise<ProductionPlan[]> => {
    const response = await api.post('/production/bulk', payload);
    return response.data;
  },
};

export default api;
