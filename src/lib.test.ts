import { describe, expect, it } from 'vitest'
import { bridgeSeed } from './seed'
import { parseTeachingProjectRows, validateGraph } from './lib'

describe('能力图谱结构校验', () => {
  it('桥隧种子图谱可以通过校验', () => {
    expect(validateGraph(bridgeSeed).errors).toEqual([])
  })
  it('阻止重复编码', () => {
    const graph = structuredClone(bridgeSeed); graph.nodes.push({ ...graph.nodes[0], id: 'duplicate' })
    expect(validateGraph(graph).errors.some(error => error.includes('重复'))).toBe(true)
  })
  it('阻止跨层关系', () => {
    const graph = structuredClone(bridgeSeed); graph.edges.push({ id: 'bad-level', source: 'P01', target: 'C01' })
    expect(validateGraph(graph).errors.some(error => error.includes('相邻层级'))).toBe(true)
  })
  it('报告孤立节点', () => {
    const graph = structuredClone(bridgeSeed); graph.nodes.push({ id: 'orphan', code: 'K99', name: '孤立知识', description: '', level: 5, order: 99 })
    expect(validateGraph(graph).warnings.some(warning => warning.includes('K99'))).toBe(true)
  })
  it('解析教学项目转化表中的 P → T → A → S → Z 关系', () => {
    const graph = parseTeachingProjectRows([
      ['教学项目', '教学任务', '工作流程/活动', '技能点', '知识点', '建议学时'],
      ['项目一：示例课程\n（2学时）', '任务1.1 示例任务', 'A1.1.1 示例活动能力（S1.1.1、S1.1.2）', 'S1.1.1 示例技能一（Z1.1.1）\nS1.1.2 示例技能二（Z1.1.1、Z1.1.2）', 'Z1.1.1 复用知识；\nZ1.1.2 专属知识；', 2],
    ], bridgeSeed)
    expect(graph.levels.map(level => level.name)).toEqual(['项目', '教学任务', '工作流程/活动', '技能点', '知识点'])
    expect(graph.nodes).toHaveLength(7)
    expect(graph.edges).toHaveLength(7)
    expect(validateGraph(graph).errors).toEqual([])
  })
})
