/**
 * Cloud Logger
 * GCP Cloud Loggingに対応した構造化ログ出力クラス
 */

import type { CloudLoggingEntry, CloudRunLabels, LogPayload, LogSeverity } from './types.ts';

function cloudRunLabels(): CloudRunLabels | undefined {
  const service = Deno.env.get('K_SERVICE');
  if (service) {
    return { service, revision: Deno.env.get('K_REVISION') || '' };
  }
  const job = Deno.env.get('CLOUD_RUN_JOB');
  if (job) {
    return { job, execution: Deno.env.get('CLOUD_RUN_EXECUTION') || '' };
  }
  return undefined;
}

export class CloudLogger {
  /**
   * Cloud Loggingエントリをフォーマット
   */
  private static formatEntry(
    severity: LogSeverity,
    message: string,
    payload?: LogPayload,
  ): CloudLoggingEntry {
    const entry: CloudLoggingEntry = {
      severity,
      message,
    };

    if (payload) {
      entry.jsonPayload = payload;
    }

    const labels = cloudRunLabels();
    if (labels) {
      entry['logging.googleapis.com/labels'] = labels;
    }

    return entry;
  }

  /**
   * ログ出力すべきかどうかを判定
   */
  private static shouldLog(severity: LogSeverity): boolean {
    const env = Deno.env.get('NODE_ENV') || 'production';
    // 本番環境のみDEBUGログを抑制
    if (env === 'production' && severity === 'DEBUG') {
      return false;
    }
    return true;
  }

  /**
   * ログを出力
   */
  private static log(
    severity: LogSeverity,
    message: string,
    payload?: LogPayload,
  ): void {
    if (!this.shouldLog(severity)) return;

    const entry = this.formatEntry(severity, message, payload);

    // Cloud Runで自動的に収集される
    console.log(JSON.stringify(entry));
  }

  /**
   * DEBUGレベルログ（開発環境のみ）
   */
  static debug(message: string, payload?: LogPayload): void {
    this.log('DEBUG', message, payload);
  }

  /**
   * INFOレベルログ（正常な処理完了）
   */
  static info(message: string, payload?: LogPayload): void {
    this.log('INFO', message, payload);
  }

  /**
   * WARNINGレベルログ（警告、処理は継続）
   */
  static warning(message: string, payload?: LogPayload): void {
    this.log('WARNING', message, payload);
  }

  /**
   * ERRORレベルログ（エラー、個別処理失敗）
   */
  static error(message: string, payload?: LogPayload): void {
    this.log('ERROR', message, payload);
  }

  /**
   * CRITICALレベルログ（重大エラー、システム全体影響）
   */
  static critical(message: string, payload?: LogPayload): void {
    this.log('CRITICAL', message, payload);
  }
}
