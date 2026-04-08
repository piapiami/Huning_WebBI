import { useQuery } from '@tanstack/react-query';
import { deviceApi, statsApi } from '../services/api';
import { useStore } from '../store/useStore';
import { DeviceStatus, Device, DeviceTimeline, OverviewStats, ParameterTrendData, WorkOrderSummary } from '../types';

type StatusCalendarData = {
  devices: { deviceId: number; deviceName: string }[];
  dates: string[];
  data: { running: number; waiting: number; alarm: number }[][];
};

const getRefreshIntervalMs = (intervalSeconds?: number): number => Math.max(5, intervalSeconds ?? 20) * 1000;

/** 当前日期字符串 (YYYY-MM-DD)，用作 queryKey 的一部分，确保跨天后缓存隔离 */
const todayKey = (): string => new Date().toISOString().slice(0, 10);

/** 判断当前是否在非工作时间（凌晨等），此时 from===to 意味着零长度范围 */
const isZeroRange = (from: Date, to: Date): boolean => from.getTime() === to.getTime();

const computeWorkHoursRefetchInterval = (schedule: {
  enabled: boolean;
  start: string;
  end: string;
  intervalSeconds?: number;
}): number | false => {
  if (!schedule.enabled) return false;
  try {
    const now = new Date();
    const [sh, sm] = schedule.start.split(':').map((n) => parseInt(n, 10));
    const [eh, em] = schedule.end.split(':').map((n) => parseInt(n, 10));
    const start = new Date(now);
    start.setHours(sh, sm, 0, 0);
    const end = new Date(now);
    end.setHours(eh, em, 0, 0);
    if (now >= start && now <= end) {
      return getRefreshIntervalMs(schedule.intervalSeconds);
    }
    return false;
  } catch {
    return getRefreshIntervalMs(schedule.intervalSeconds);
  }
};

export const useDevices = (includeParameters: boolean = true) => {
  const { filters, schedule } = useStore();
  const refetchInterval = computeWorkHoursRefetchInterval(schedule);

  // 使用稳定的 queryKey，只包含必要的过滤条件（不包含 to 时间的毫秒部分）
  // 这样可以避免因为 to 时间微小变化导致的不必要重新渲染
  const stableFromKey = filters.from.toISOString().slice(0, 16); // 只取到分钟
  const stableToKey = filters.to.toISOString().slice(0, 16);

  // 非工作时间 (from === to) 不使用 keepPreviousData，确保凌晨后不显示昨日数据
  const zeroRange = isZeroRange(filters.from, filters.to);

  return useQuery<Device[]>({
    queryKey: ['devices', todayKey(), stableFromKey, stableToKey, filters.islandName, filters.status, filters.query, filters.deviceIds],
    queryFn: () => {
      // 零范围时直接返回空数组，避免无效API调用
      if (zeroRange) return Promise.resolve([] as Device[]);
      return deviceApi.getDevices({
        from: filters.from.toISOString(),
        to: filters.to.toISOString(),
        status: filters.status !== 'all' ? (filters.status as DeviceStatus) : undefined,
        q: filters.query,
        deviceIds: filters.deviceIds,
        includeParameters,
      });
    },
    enabled: !!filters.from && !!filters.to,
    staleTime: 15000,
    refetchInterval: zeroRange ? false : refetchInterval, // 非工作时间不自动刷新
    keepPreviousData: !zeroRange, // 非工作时间不保留旧数据
  });
};

export const useAllDevices = () => {
  const { filters } = useStore();
  return useQuery<Device[]>({
    queryKey: ['all-devices', filters.from, filters.to],
    queryFn: () => deviceApi.getDevices({
      from: filters.from.toISOString(),
      to: filters.to.toISOString(),
      includeParameters: false,
    }),
    staleTime: 300000,
    refetchInterval: false,
  });
};

export const useDevice = (deviceId: number) => {
  const { filters } = useStore();

  return useQuery<Device>({
    queryKey: ['device', deviceId, filters],
    queryFn: () => deviceApi.getDevice(deviceId, {
      from: filters.from.toISOString(),
      to: filters.to.toISOString(),
    }),
    enabled: !!deviceId,
    staleTime: 15000,
  });
};

export const useDeviceTimeline = (deviceId: number, hours: number = 24) => {
  const from = new Date(Date.now() - hours * 60 * 60 * 1000);
  const to = new Date();

  return useQuery<DeviceTimeline>({
    queryKey: ['device-timeline', deviceId, hours],
    queryFn: () => deviceApi.getDeviceTimeline(deviceId, {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity: 'hour',
    }),
    enabled: !!deviceId,
    staleTime: 30000,
  });
};

export const useDeviceTimelineByFilters = (deviceId: number, granularity: 'hour' | 'day' = 'hour') => {
  const { filters } = useStore();
  return useQuery<DeviceTimeline>({
    queryKey: ['device-timeline', deviceId, filters.from.toISOString(), filters.to.toISOString(), granularity],
    queryFn: () => deviceApi.getDeviceTimeline(deviceId, {
      from: filters.from.toISOString(),
      to: filters.to.toISOString(),
      granularity,
    }),
    enabled: !!deviceId && !!filters.from && !!filters.to,
    staleTime: 30000,
  });
};

export const useDeviceTimelineRange = (deviceId: number, from: Date, to: Date, granularity: 'hour' | 'day' = 'hour') => {
  return useQuery<DeviceTimeline>({
    queryKey: ['device-timeline', deviceId, from.toISOString(), to.toISOString(), granularity],
    queryFn: () => deviceApi.getDeviceTimeline(deviceId, {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity,
    }),
    enabled: !!deviceId && !!from && !!to,
    staleTime: 30000,
  });
};

export const useParameterTrend = (deviceId: number, paramName: string, hours: number = 24) => {
  const from = new Date(Date.now() - hours * 60 * 60 * 1000);
  const to = new Date();

  return useQuery<ParameterTrendData>({
    queryKey: ['parameter-trend', deviceId, paramName, hours],
    queryFn: () => deviceApi.getParameterTrend(deviceId, paramName, {
      from: from.toISOString(),
      to: to.toISOString(),
      interval: '30min',
    }),
    enabled: !!deviceId && !!paramName,
    staleTime: 60000,
  });
};

export const useParameterTrendByFilters = (deviceId: number, paramName: string) => {
  const { filters } = useStore();
  return useQuery<ParameterTrendData>({
    queryKey: ['parameter-trend', deviceId, paramName, filters.from, filters.to],
    queryFn: () => deviceApi.getParameterTrend(deviceId, paramName, {
      from: filters.from.toISOString(),
      to: filters.to.toISOString(),
      interval: '30min',
    }),
    enabled: !!deviceId && !!paramName && !!filters.from && !!filters.to,
    staleTime: 60000,
  });
};

export const useWorkOrders = (deviceId: number) => {
  const { filters } = useStore();

  return useQuery<WorkOrderSummary>({
    queryKey: ['work-orders', deviceId, filters],
    queryFn: () => deviceApi.getWorkOrders(deviceId, {
      from: filters.from.toISOString(),
      to: filters.to.toISOString(),
    }),
    enabled: !!deviceId,
    staleTime: 30000,
  });
};

export const useOverviewStats = () => {
  const { filters, schedule } = useStore();
  const refetchInterval = computeWorkHoursRefetchInterval(schedule);
  const staleTimeMs = getRefreshIntervalMs(schedule.intervalSeconds) / 2;
  const zeroRange = isZeroRange(filters.from, filters.to);

  const stableFromKey = filters.from.toISOString().slice(0, 16);
  const stableToKey = filters.to.toISOString().slice(0, 16);

  return useQuery<OverviewStats>({
    queryKey: ['overview-stats', todayKey(), stableFromKey, stableToKey, filters.islandName, filters.status, filters.query, filters.deviceIds],
    queryFn: () => {
      // 零范围时返回空概览数据
      if (zeroRange) return Promise.resolve({ kpi: { total: 0, running: 0, waiting: 0, alarm: 0, oeeAvg: 0, workOrderTotal: 0 }, islands: [], top: [] } as OverviewStats);
      return statsApi.getOverview({
        from: filters.from.toISOString(),
        to: filters.to.toISOString(),
        islandName: filters.islandName,
        status: filters.status !== 'all' ? (filters.status as DeviceStatus) : undefined,
        q: filters.query,
        deviceIds: filters.deviceIds,
      });
    },
    staleTime: staleTimeMs,
    refetchInterval: zeroRange ? false : refetchInterval,
    keepPreviousData: !zeroRange,
  });
};

// Hook to get timelines for multiple devices
export const useMultipleDeviceTimelines = (deviceIds: number[]) => {
  const { filters, schedule } = useStore();
  const refetchInterval = computeWorkHoursRefetchInterval(schedule);
  const staleTimeMs = getRefreshIntervalMs(schedule.intervalSeconds) / 2;

  // 使用稳定的 queryKey
  const stableFromKey = filters.from.toISOString().slice(0, 16);
  const stableToKey = filters.to.toISOString().slice(0, 16);

  const zeroRange = isZeroRange(filters.from, filters.to);

  return useQuery<DeviceTimeline[]>({
    queryKey: ['multiple-device-timelines', todayKey(), deviceIds, stableFromKey, stableToKey],
    queryFn: async () => {
      // 零范围时返回空时间线数组
      if (zeroRange) return [] as DeviceTimeline[];
      const timelines = await Promise.all(
        deviceIds.map(id =>
          deviceApi.getDeviceTimeline(id, {
            from: filters.from.toISOString(),
            to: filters.to.toISOString(),
            granularity: 'hour',
          }).catch(() => ({ deviceId: id, timeline: [], summary: {} }))
        )
      );
      return timelines;
    },
    enabled: deviceIds.length > 0 && !!filters.from && !!filters.to,
    staleTime: staleTimeMs,
    refetchInterval: zeroRange ? false : refetchInterval,
    keepPreviousData: !zeroRange,
  });
};

// Hook to get OEE trend for a device
export const useDeviceOEETrend = (deviceId: number | null, days: number = 7) => {
  return useQuery<{ deviceId: number; deviceName: string; days: number; trend: { date: string; oee: number }[] } | null>({
    queryKey: ['device-oee-trend', deviceId, days],
    queryFn: async () => {
      if (!deviceId) return null;
      return deviceApi.getOEETrend(deviceId, days);
    },
    enabled: !!deviceId,
    staleTime: 60000, // Cache for 1 minute
  });
};

// Hook to get status calendar for all devices
export const useStatusCalendar = (params?: {
  fromDate?: string;
  toDate?: string;
  days?: number;
}) => {
  const { schedule } = useStore();
  const refetchInterval = computeWorkHoursRefetchInterval(schedule);
  const staleTimeMs = getRefreshIntervalMs(schedule.intervalSeconds) / 2;

  return useQuery<StatusCalendarData>({
    queryKey: ['status-calendar', todayKey(), params?.fromDate, params?.toDate, params?.days],
    queryFn: () => deviceApi.getStatusCalendar(params),
    staleTime: staleTimeMs,
    refetchInterval,
    keepPreviousData: true,
  });
};
