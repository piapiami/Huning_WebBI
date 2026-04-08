export type DeviceStatus = 'running' | 'waiting' | 'alarm' | 'no_data';

export interface Device {
  deviceId: number;
  deviceName: string;
  islandName?: string;
  status: DeviceStatus;
  statusSince: string;
  statusDurationMinutes: number;
  statusText: string;
  lastUploadAt?: string; // 设备状态最后上传时间（可选，用于严格“有无数据”判定）
  isActive: boolean;
  oee: number;
  workOrderCount: number;
  parameters: Parameter[];
}

export interface Parameter {
  name: string;
  passRate: number;
  unit: string;
  nominalValue?: number;
  lowerLimit?: number;
  upperLimit?: number;
}

export interface TimelineSegment {
  status: DeviceStatus;
  startTime: string;
  endTime?: string;
  durationMinutes: number;
}

export interface DeviceTimeline {
  deviceId: number;
  timeline: TimelineSegment[];
  summary: Record<string, number>;
}

export interface ParameterDataPoint {
  timestamp: string;
  value: number;
  isPass: boolean;
  orderNumber: string;
  operator?: string;
}

export interface ParameterLimits {
  upperLimit?: number | null;
  lowerLimit?: number | null;
  nominal?: number | null;
}

export interface ParameterStatistics {
  totalPoints: number;
  passPoints: number;
  failPoints: number;
  passRate: number;
  average: number;
  maximum: number;
  minimum: number;
}

export interface ParameterTrendData {
  deviceId: number;
  paramName: string;
  unit: string;
  limits: ParameterLimits;
  dataPoints: ParameterDataPoint[];
  statistics: ParameterStatistics;
}

export interface WorkOrderSummary {
  deviceId: number;
  period: {
    from: string;
    to: string;
  };
  workOrderCount: number;
  completedOrders: Array<{
    orderNumber: string;
    completedAt: string;
    partCount: number;
  }>;
}

export interface OverviewStats {
  kpi: {
    total: number;
    running: number;
    waiting: number;
    alarm: number;
    oeeAvg: number;
    workOrderTotal: number;
  };
  islands: IslandSummary[];
  top: TopDevice[];
}

export interface IslandSummary {
  islandName: string;
  devices: number;
  running: number;
  waiting: number;
  alarm: number;
  avgOEE: number;
}

export interface TopDevice {
  deviceId: number;
  deviceName: string;
  islandName: string;
  status: DeviceStatus;
  durationMinutes: number;
}

export interface Filters {
  from: Date;
  to: Date;
  islandName?: string;
  status?: DeviceStatus | 'all';
  query?: string;
  deviceIds?: number[];
}

export interface RefreshSchedule {
  start: string;
  end: string;
  intervalSeconds: number;
  enabled: boolean;
  staleSeconds?: number;
  carouselIntervalSeconds?: number;
  statusDistributionDefaultDays?: number; // 运行状态分布默认回溯天数，默认30天
}

export interface SystemSettings {
  workTime: WorkTimeSettings;
  islands: IslandConfiguration[];
}

export interface WorkTimeSettings {
  startTime: string;
  endTime: string;
  refreshIntervalSeconds: number;
  enabled: boolean;
  carouselIntervalSeconds?: number; // 滚动轮播周期（秒），默认30秒
  statusDistributionDefaultDays?: number; // 运行状态分布默认回溯天数，默认30天
}

export interface IslandConfiguration {
  id: number;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  showWorkOrderCount?: boolean; // 是否在看板显示本岛工单数
  devices: IslandDevice[];
  createdAt: string;
  updatedAt: string;
}

export interface IslandDevice {
  deviceId: number;
  deviceName: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AvailableDevice {
  deviceId: number;
  deviceName: string;
  status: string;
  isAssigned: boolean;
  assignedIsland?: string;
}


export interface DatabaseConfig {
  driver?: 'MSSQL';
  server: string;
  instance?: string;
  database: string;
  username?: string;
  password?: string;
  trustedConnection: boolean;
  encrypt: boolean;
  trustServerCertificate: boolean;
}

export interface MachineCatalogItem {
  id: number;
  name: string;
  groupId?: number | null;
  updateTime: string;
}

// Production plan (per island per day)
export interface ProductionPlan {
  id: number;
  islandID: number; // FK to IslandConfiguration.Id
  number: number;
  time: string; // yyyy-MM-dd
  islandName?: string;
}
