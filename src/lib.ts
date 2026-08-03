import * as XLSX from 'xlsx'
import type { Graph, MapEdge, MapNode, ValidationResult } from './types'

export const validateGraph = (graph: Graph): ValidationResult => {
  const errors: string[] = []; const warnings: string[] = []; const nodeById = new Map<string, MapNode>(); const codes = new Set<string>()
  graph.nodes.forEach((node, index) => {
    if (!node.code.trim() || !node.name.trim()) errors.push(`节点第 ${index + 1} 行缺少编码或名称`)
    if (codes.has(node.code)) errors.push(`节点编码重复：${node.code}`); codes.add(node.code); nodeById.set(node.id, node)
    if (node.level < 1 || node.level > 5) errors.push(`${node.code} 的层级必须在 1–5 之间`)
  })
  const seen = new Set<string>(); const connected = new Set<string>()
  graph.edges.forEach((edge, index) => {
    const source = nodeById.get(edge.source); const target = nodeById.get(edge.target); const key = `${edge.source}>${edge.target}`
    if (!source || !target) errors.push(`关系第 ${index + 1} 行引用了不存在的节点`)
    else if (target.level !== source.level + 1) errors.push(`${source.code} → ${target.code} 不是相邻层级关系`)
    if (seen.has(key)) errors.push(`关系重复：${key}`); seen.add(key); connected.add(edge.source); connected.add(edge.target)
  })
  graph.nodes.filter(n => !connected.has(n.id)).forEach(n => warnings.push(`${n.code} 未与其他节点关联`))
  const visited = new Set<string>(); const stack = new Set<string>(); const outgoing = new Map<string, string[]>()
  graph.edges.forEach(e => outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e.target]))
  const visit = (id: string): boolean => { if (stack.has(id)) return true; if (visited.has(id)) return false; visited.add(id); stack.add(id); const cyclic = (outgoing.get(id) ?? []).some(visit); stack.delete(id); return cyclic }
  if (graph.nodes.some(n => visit(n.id))) errors.push('存在循环关系')
  return { errors, warnings }
}

export const exportExcel = (graph: Graph) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ 图谱名称: graph.title, 描述: graph.description, 是否公开: graph.published ? '是' : '否' }]), '图谱信息')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(graph.levels.map(l => ({ 层级: l.id, 名称: l.name, 颜色: l.color }))), '层级配置')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(graph.nodes.map(n => ({ 编码: n.code, 名称: n.name, 说明: n.description, 层级: n.level, 排序: n.order, 主图聚合组: n.group ?? '' }))), '节点')
  const byId = new Map(graph.nodes.map(n => [n.id, n.code]))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(graph.edges.map(e => ({ 父节点编码: byId.get(e.source), 子节点编码: byId.get(e.target) }))), '关系')
  XLSX.writeFile(wb, `${graph.title}-能力图谱.xlsx`)
}

const codesIn = (text: string, prefix: string) => [...text.matchAll(new RegExp(`${prefix}\\d+\\.\\d+\\.\\d+`, 'g'))].map(match => match[0])
const titleWithoutLinks = (text: string) => text.replace(/[（(][SZ]\d+[^）)]*[）)]/g, '').replace(/[；;]\s*$/, '').trim()

/** 将“教学项目转化”矩阵解析为可缩放的 P → T → A → S → Z 完整图谱。 */
export const parseTeachingProjectRows = (rows: unknown[][], base: Graph): Graph => {
  const nodes = new Map<string, MapNode>(); const edges = new Map<string, MapEdge>(); const taskHours = new Map<string, number>(); const order = [0, 0, 0, 0, 0]
  const addNode = (code: string, name: string, level: number, description = '') => {
    if (!nodes.has(code)) { order[level - 1] += 1; nodes.set(code, { id: code, code, name, description, level, order: order[level - 1] }) }
  }
  const addEdge = (source: string, target: string) => edges.set(`${source}-${target}`, { id: `${source}-${target}`, source, target })
  let projectCode = ''; let projectNumber = 0
  rows.slice(1).forEach(row => {
    const [projectRaw, taskRaw, activityRaw, skillRaw, knowledgeRaw, hoursRaw] = row.map(value => String(value ?? '').trim())
    if (projectRaw) {
      projectNumber += 1; projectCode = `P${String(projectNumber).padStart(2, '0')}`
      addNode(projectCode, projectRaw.replace(/\s*[（(]\d+学时[）)]/g, '').replace(/\n/g, ' ').trim(), 1, projectRaw)
    }
    if (!taskRaw || !projectCode) return
    const taskMatch = taskRaw.match(/任务\s*(\d+\.\d+)/); if (!taskMatch) return
    const taskCode = `T${taskMatch[1]}`; addNode(taskCode, taskRaw, 2, hoursRaw ? `建议学时：${hoursRaw} 学时` : ''); addEdge(projectCode, taskCode)
    const activities = activityRaw.split(/\r?\n/).map(line => line.trim()).filter(line => /^A\d+\.\d+\.\d+/.test(line))
    activities.forEach(line => {
      const code = line.match(/^([A]\d+\.\d+\.\d+)/)?.[1]; if (!code) return
      addNode(code, titleWithoutLinks(line.replace(code, '')), 3); addEdge(taskCode, code)
      codesIn(line, 'S').forEach(skillCode => addEdge(code, skillCode))
    })
    const skills = skillRaw.split(/\r?\n/).map(line => line.trim()).filter(line => /^S\d+\.\d+\.\d+/.test(line))
    skills.forEach(line => {
      const code = line.match(/^([S]\d+\.\d+\.\d+)/)?.[1]; if (!code) return
      addNode(code, titleWithoutLinks(line.replace(code, '')), 4)
      codesIn(line, 'Z').forEach(knowledgeCode => addEdge(code, knowledgeCode))
    })
    const knowledge = knowledgeRaw.split(/\r?\n/).map(line => line.trim()).filter(line => /^Z\d+\.\d+\.\d+/.test(line))
    knowledge.forEach(line => {
      const code = line.match(/^([Z]\d+\.\d+\.\d+)/)?.[1]; if (!code) return
      addNode(code, line.replace(code, '').replace(/[；;]\s*$/, '').trim(), 5)
    })
  })
  return { ...base, description: '由“教学项目转化”Excel 自动解析生成的课程大能力图谱。', updatedAt: new Date().toISOString().slice(0, 10), levels: base.levels.map((level, index) => ({ ...level, name: ['项目', '教学任务', '工作流程/活动', '技能点', '知识点'][index] })), nodes: [...nodes.values()], edges: [...edges.values()] }
}

export const parseExcel = async (file: File, base: Graph): Promise<{ graph?: Graph; errors: string[] }> => {
  const wb = XLSX.read(await file.arrayBuffer())
  if (wb.Sheets['教学项目转化']) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['教学项目转化'], { header: 1, defval: '' })
    const header = rows[0]?.map(value => String(value).trim()) ?? []
    if (header.slice(0, 5).join('|') !== '教学项目|教学任务|工作流程/活动|技能点|知识点') return { errors: ['“教学项目转化”工作表表头不符合预期，请保留前五列名称。'] }
    const graph = parseTeachingProjectRows(rows, base); return { graph, errors: validateGraph(graph).errors }
  }
  const read = (name: string) => XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[name] ?? {})
  const nodesRows = read('节点'); const edgesRows = read('关系'); const levelsRows = read('层级配置'); const info = read('图谱信息')[0]
  const errors: string[] = []; if (!nodesRows.length) errors.push('“节点”工作表为空或不存在'); if (!edgesRows.length) errors.push('“关系”工作表为空或不存在'); if (errors.length) return { errors }
  const nodes: MapNode[] = nodesRows.map((r, i) => ({ id: String(r['编码'] ?? ''), code: String(r['编码'] ?? ''), name: String(r['名称'] ?? ''), description: String(r['说明'] ?? ''), level: Number(r['层级']), order: Number(r['排序'] ?? i + 1), group: String(r['主图聚合组'] ?? '') || undefined }))
  const edges: MapEdge[] = edgesRows.map((r, i) => ({ id: `import-${i}`, source: String(r['父节点编码'] ?? ''), target: String(r['子节点编码'] ?? '') }))
  const graph: Graph = { ...base, title: String(info?.['图谱名称'] ?? base.title), description: String(info?.['描述'] ?? base.description), nodes, edges, levels: levelsRows.length ? levelsRows.map((r, i) => ({ id: Number(r['层级'] ?? i + 1), name: String(r['名称'] ?? ''), color: String(r['颜色'] ?? base.levels[i]?.color ?? '#0aa6e8') })) : base.levels }
  return { graph, errors: validateGraph(graph).errors }
}

export const loadLocal = (fallback: Graph): Graph[] => { try { const saved = localStorage.getItem('capability-maps'); return saved ? JSON.parse(saved) : [fallback] } catch { return [fallback] } }
export const saveLocal = (graphs: Graph[]) => localStorage.setItem('capability-maps', JSON.stringify(graphs))
