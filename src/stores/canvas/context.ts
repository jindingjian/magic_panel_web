/**
 * 画布 store 模块共享上下文类型，负责收拢模块间依赖的轻量 ref 和回调签名。
 */

/**
 * 封装共享状态的接口。
 * 用于在子模块之间传递 Vue `Ref`，以避免直接传递整个 Store 实例或产生循环依赖。
 */
export interface StoreValue<T> {
  /**
   * 共享的响应式值。
   */
  value: T
}
