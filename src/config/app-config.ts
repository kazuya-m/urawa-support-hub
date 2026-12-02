export interface CloudTasksConfig {
  projectId: string;
  location: string;
  queueName: string;
  enableDebugLogs: boolean;
  nodeEnv: string;
  serviceAccountEmail?: string;
}

export interface LineClientConfig {
  channelAccessToken: string;
}

export interface SupabaseConfig {
  url?: string;
  serviceRoleKey?: string;
}

export interface CloudRunJobConfig {
  executionId?: string;
  taskAttempt?: string;
}

export interface AppConfig {
  nodeEnv?: string;
  cloudTasks: CloudTasksConfig | null;
  line: LineClientConfig;
  supabase: SupabaseConfig;
  notificationUrl: string;
  cloudRunJob: CloudRunJobConfig;
}

const getCloudTasksConfig = (): CloudTasksConfig | null => {
  // CLOUD_RUN_JOB は Cloud Run のジョブの実行環境だけが設定する
  if (!Deno.env.get('CLOUD_RUN_JOB')) return null;
  return {
    projectId: Deno.env.get('GC_PROJECT_ID') || '',
    location: Deno.env.get('CLOUD_TASKS_LOCATION') || Deno.env.get('GCP_REGION') ||
      'asia-northeast1',
    queueName: 'notifications',
    enableDebugLogs: Deno.env.get('CLOUD_TASKS_DEBUG') === 'true',
    nodeEnv: Deno.env.get('NODE_ENV') || 'development',
    serviceAccountEmail: Deno.env.get('CLOUD_TASKS_SERVICE_ACCOUNT'),
  };
};

export const getAppConfig = (): AppConfig => ({
  nodeEnv: Deno.env.get('NODE_ENV'),
  cloudTasks: getCloudTasksConfig(),
  line: {
    channelAccessToken: Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN') || '',
  },
  supabase: {
    url: Deno.env.get('SUPABASE_URL'),
    serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  },
  notificationUrl: Deno.env.get('CLOUD_RUN_NOTIFICATION_URL') || '',
  cloudRunJob: {
    executionId: Deno.env.get('CLOUD_RUN_EXECUTION'),
    taskAttempt: Deno.env.get('CLOUD_RUN_TASK_ATTEMPT'),
  },
});
