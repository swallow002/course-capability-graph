export type Level = { id: number; name: string; color: string }
export type MapNode = { id: string; code: string; name: string; description: string; level: number; order: number; group?: string }
export type MapEdge = { id: string; source: string; target: string }
export type Graph = { id: string; title: string; description: string; published: boolean; updatedAt: string; levels: Level[]; nodes: MapNode[]; edges: MapEdge[]; totalHours?: number }
export type ValidationResult = { errors: string[]; warnings: string[] }

export const levelPalette = ['#0aa6e8', '#347fc4', '#32a66a', '#e68b35', '#8c68b4']
