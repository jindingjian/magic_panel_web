/**
 * 画布 store 内部常量，负责集中维护同步、历史和媒体切分相关配置。
 */

/**
 * 数据同步的防抖等待时间（毫秒）。
 * 当节点或边被修改时，延迟该时间后再向服务器同步，避免频繁触发网络请求。
 */
export const SYNC_DEBOUNCE_MS = 500

/**
 * 同步失败后的重试间隔时间（毫秒）。
 */
export const SYNC_RETRY_MS = 2_000

/**
 * AI 任务状态轮询的时间间隔（毫秒）。
 */
export const TASK_POLL_MS = 1_500

/**
 * 历史记录（撤销栈/重做栈）的最大深度限制。
 */
export const HISTORY_LIMIT = 100

/**
 * 历史记录合并的时间窗口（毫秒）。
 * 在此时间窗口内，针对同一个 mergeKey 的连续更新（如文字输入）会被合并为一步历史。
 */
export const HISTORY_MERGE_MS = 1_000

/**
 * 支持的媒体（图片）九宫格切分网格大小集合。
 * 例如：2x2, 3x3, 4x4。
 */
export const MEDIA_SPLIT_GRID_SIZES = new Set<number>([2, 3, 4])

/**
 * 切分出来的子节点在画布上的 X 轴初始偏移量。
 */
export const MEDIA_SPLIT_OFFSET_X = 96

/**
 * 切分出的子节点之间的横向间距 (Gap X)。
 */
export const MEDIA_SPLIT_GAP_X = 64

/**
 * 切分出的子节点之间的纵向间距 (Gap Y)。
 */
export const MEDIA_SPLIT_GAP_Y = 56

/**
 * 切分出的子节点头部高度，用于布局计算。
 */
export const MEDIA_SPLIT_HEADER_HEIGHT = 28
