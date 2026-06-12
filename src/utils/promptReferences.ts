const NODE_REFERENCE_PATTERN = /\{\{@node:([^}]+)\}\}/g

export interface PromptNodeReference {
  nodeId: string
  token: string
  start: number
  end: number
}

export function createPromptNodeReference(nodeId: string) {
  return `{{@node:${nodeId}}}`
}

export function getPromptNodeReferences(prompt: string): PromptNodeReference[] {
  return [...prompt.matchAll(NODE_REFERENCE_PATTERN)].map(match => ({
    nodeId: match[1] ?? '',
    token: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }))
}

export function removePromptNodeReferences(prompt: string, nodeId: string) {
  const token = createPromptNodeReference(nodeId)
  return prompt.split(token).join('')
}
