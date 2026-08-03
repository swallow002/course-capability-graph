import { useMemo, useRef, useState } from 'react'
import { BaseEdge, ReactFlow, Background, Controls, getBezierPath, getSmoothStepPath, MiniMap, Position, type Edge, type EdgeProps, type Node } from '@xyflow/react'
import { Download, FileSpreadsheet, FileUp, FolderPlus, PanelRightOpen, Plus, Save, Search, Share2, Table2, X, ZoomIn } from 'lucide-react'
import { toPng } from 'html-to-image'
import { jsPDF } from 'jspdf'
import { bridgeSeed } from './seed'
import { exportExcel, loadLocal, parseExcel, saveLocal, validateGraph } from './lib'
import type { Graph, MapNode } from './types'
import '@xyflow/react/dist/style.css'
import './styles.css'
import './map-style.css'

/**
 * 课程大图使用“递归枝干”而非全局五列排序：每个任务是一棵独立子树。
 * 同一逻辑节点出现在多个枝条时，显示为多个引用实例，避免交叉线破坏可读性。
 */
const courseTree = (graph: Graph) => {
  const byId = new Map(graph.nodes.map(node => [node.id, node])); const outgoing = new Map<string, MapNode[]>()
  graph.edges.forEach(edge => { const child = byId.get(edge.target); if (child) outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), child]) })
  outgoing.forEach(children => children.sort((a, b) => a.order - b.order))
  const widths = [210, 230, 255, 300, 235]; const rowHeight = 56; const branchGap = 18; const columnGap = 82
  const heightOf = (node: MapNode, trail: Set<string>): number => {
    const children = outgoing.get(node.id) ?? []; if (!children.length || trail.has(node.id)) return rowHeight
    const nextTrail = new Set(trail); nextTrail.add(node.id)
    return Math.max(rowHeight, children.reduce((sum, child) => sum + heightOf(child, nextTrail), 0) + branchGap * (children.length - 1))
  }
  const nodes: Node[] = []; const edges: Edge[] = []
  const place = (node: MapNode, startY: number, path: string, trail: Set<string>): { id: string; height: number } => {
    const id = `${path}/${node.id}`; const height = heightOf(node, trail); const levelIndex = node.level - 1
    nodes.push({ id, position: { x: levelIndex * (widths[levelIndex] + columnGap), y: startY + (height - rowHeight) / 2 }, data: { label: `${node.code}\n${node.name}`, members: [node] }, style: { width: widths[levelIndex], minHeight: rowHeight, border: `1.5px solid ${graph.levels[levelIndex].color}`, borderRadius: 4, padding: '8px 10px', fontSize: levelIndex >= 3 ? 10 : 11, lineHeight: 1.35, whiteSpace: 'pre-line', textAlign: 'center', color: levelIndex === 0 ? 'white' : '#183044', background: levelIndex === 0 ? graph.levels[levelIndex].color : '#fff' } })
    const children = outgoing.get(node.id) ?? []; const nextTrail = new Set(trail); nextTrail.add(node.id); let cursor = startY
    children.forEach(child => { const placed = place(child, cursor, id, nextTrail); edges.push({ id: `${id}-${placed.id}`, source: id, target: placed.id, type: 'smoothstep', style: { stroke: '#86a0b5', strokeWidth: 1.2 } }); cursor += placed.height + branchGap })
    return { id, height }
  }
  const projects = graph.nodes.filter(node => node.level === 1).sort((a, b) => a.order - b.order); let cursor = 40
  projects.forEach(project => { const placed = place(project, cursor, 'root', new Set()); cursor += placed.height + 72 })
  return { nodes, edges, focusY: nodes.find(node => node.id === `root/${projects[0]?.id}`)?.position.y ?? 40 }
}

const RelationEdge = ({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style }: EdgeProps) => {
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: .28 })
  return <><BaseEdge id={id} path={path} style={style}/><circle cx={sourceX} cy={sourceY} r="3" fill="#4fa6bb"/><circle cx={targetX} cy={targetY} r="3" fill="#4fa6bb"/></>
}
const DottedEdge = ({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style }: EdgeProps) => {
  const [path] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 10 })
  const dotColor = typeof style?.stroke === 'string' ? style.stroke : '#4f90c1'
  return <><BaseEdge id={id} path={path} style={style}/><circle cx={sourceX} cy={sourceY} r="3" fill={dotColor}/><circle cx={targetX} cy={targetY} r="3" fill={dotColor}/></>
}
const edgeTypes = { relation: RelationEdge, dotted: DottedEdge }
// Width follows the actual longest rendered line, with 20px padding on both sides.
const textWidth = (text: string, font: number) => Math.max(...text.split('\n').map(line => [...line].reduce((sum, c) => sum + (/[^\x00-\xff]/.test(c) ? font : font * .62), 0)))
const sameWidth = (items: string[], font: number) => Math.ceil(Math.max(1, ...items.map(item => textWidth(item, font))) + 40)
const cnNumber = (value: number) => ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][value - 1] ?? String(value)

const taskPartitionLayout = (graph: Graph) => {
  const byId = new Map(graph.nodes.map(n => [n.id, n])); const children = new Map<string, MapNode[]>()
  graph.edges.forEach(e => { const target = byId.get(e.target); if (target) children.set(e.source, [...(children.get(e.source) ?? []), target]) }); children.forEach(xs => xs.sort((a,b) => a.order-b.order))
  const projects = graph.nodes.filter(n => n.level===1).sort((a,b)=>a.order-b.order), tasks = graph.nodes.filter(n=>n.level===2), acts=graph.nodes.filter(n=>n.level===3), skills=graph.nodes.filter(n=>n.level===4), know=graph.nodes.filter(n=>n.level===5)
  const totalHours = graph.totalHours ?? tasks.reduce((sum, task) => sum + Number(task.description.match(/\d+(?:\.\d+)?/)?.[0] ?? 0), 0)
  const titleLabel = `《${graph.title}》课程能力图谱`
  const statsLabel = `教学任务 ${tasks.length} 个 ｜ 技能点 ${skills.length} 个 ｜ 知识点 ${know.length} 个 ｜ 总学时 ${totalHours} 学时`
  const taskIndex = new Map<string, number>(); projects.forEach(project => (children.get(project.id) ?? []).filter(n => n.level === 2).forEach((task, index) => taskIndex.set(task.id, index + 1)))
  const activityLabels = acts.map(activity => {
    const taskEdge = graph.edges.find(edge => edge.target === activity.id && byId.get(edge.source)?.level === 2)
    const projectEdge = taskEdge && graph.edges.find(edge => edge.target === taskEdge.source && byId.get(edge.source)?.level === 1)
    const projectIndex = projectEdge ? projects.findIndex(node => node.id === projectEdge.source) + 1 : 1
    const siblings = taskEdge ? (children.get(taskEdge.source) ?? []).filter(node => node.level === 3) : []
    return `${projectIndex}-${taskEdge ? taskIndex.get(taskEdge.source) ?? 1 : 1}-${siblings.findIndex(node => node.id === activity.id) + 1}  ${activity.name}`
  })
  const width=[sameWidth([graph.title],34),sameWidth(projects.map(n=>n.name),26),sameWidth(tasks.map(n=>n.name),23),sameWidth(activityLabels,19),sameWidth(skills.map(n=>n.name),16),sameWidth(know.map(n=>n.name),15)]
  const x=[40,0,0,0,0,0]; x[1]=x[0]+width[0]+68; x[2]=x[1]+width[1]+68; x[3]=x[2]+width[2]+70; x[4]=x[3]+width[3]+74; x[5]=x[4]+width[4]+150
  const h=[132,98,82,50,42,31], colors=['#f17b19','#1679c9','#ef5965','#f6a91e','#25adbd','#ff9e78'], nodes: Node[] = [], edges: Edge[] = []
  const add=(id:string,node:MapNode,level:number,cy:number,label:string)=>{ const displayLabel = level <= 2 ? node.name : label; nodes.push({id,position:{x:x[level],y:cy-h[level]/2},sourcePosition:Position.Right,targetPosition:Position.Left,data:{label:displayLabel,members:[node]},style:{width:width[level],height:h[level],border:`2px solid ${colors[level]}`,borderRadius:7,padding:level<3?'12px 20px':'10px 20px',fontSize:level===0?36:level===1?26:level===2?23:level===3?19:level===4?16:15,fontWeight:level<4?700:400,lineHeight:level<3?1.55:1.2,whiteSpace:'pre',textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box',boxShadow:'none',color:level<2?'#fff':level===3?'#593b13':'#24475d',background:level<2?colors[level]:level===4?'#effbfc':level===5?'#fff9f5':level===3?'#fffdf7':'#fff'}}) }
  const canvasTitle: MapNode = { id: `canvas-title-${graph.id}`, code: '', name: graph.title, description: '', level: 0, order: 0 }
  const titleWidth = x[5] + width[5] - x[0] + 60
  const statsWidth = sameWidth([statsLabel], 18)
  nodes.push({ id:`canvas-title/${graph.id}`, position:{x:x[0],y:16}, selectable:false, draggable:false, data:{label:titleLabel,members:[canvasTitle]}, style:{width:titleWidth,height:164,border:0,outline:'none',borderRadius:0,padding:'16px 22px 0',boxSizing:'border-box',display:'flex',alignItems:'flex-start',justifyContent:'center',fontSize:38,fontWeight:700,color:'#fff',background:'#173f68',boxShadow:'none'} })
  nodes.push({ id:`canvas-stats/${graph.id}`, position:{x:x[0]+titleWidth-statsWidth-28,y:36}, selectable:false, draggable:false, data:{label:statsLabel,members:[canvasTitle]}, style:{width:statsWidth,height:28,border:0,outline:'none',padding:0,boxSizing:'border-box',display:'flex',alignItems:'center',justifyContent:'flex-end',fontSize:18,fontWeight:600,color:'#d8eaf7',background:'transparent',boxShadow:'none'} })
  const headers = [
    { level:1, label:'教学项目' }, { level:2, label:'教学任务' }, { level:3, label:'工作流程' }, { level:4, label:'技能点' }, { level:5, label:'知识点' },
  ]
  headers.forEach(({level,label}) => nodes.push({ id:`canvas-header/${level}`, position:{x:x[level],y:110}, selectable:false, draggable:false, data:{label,members:[]}, style:{width:width[level],height:38,border:'none',borderRadius:7,padding:'0 12px',boxSizing:'border-box',display:'flex',alignItems:'center',justifyContent:'center',fontSize:20,fontWeight:700,color:'#fff',background:colors[level]} }))
  let y=205; const projectCenters:number[]=[]
  for (let pi = 0; pi < projects.length; pi += 1) { const project = projects[pi]; const taskList=(children.get(project.id)??[]).filter(n=>n.level===2); const centers:number[]=[]; for (let ti = 0; ti < taskList.length; ti += 1) { const task = taskList[ti]
    const activityList=(children.get(task.id)??[]).filter(n=>n.level===3); const rows=activityList.flatMap(a=>(children.get(a.id)??[]).filter(n=>n.level===4).map(s=>({a,s})))
    const local=new Map<string,MapNode>(); rows.forEach(({s})=>(children.get(s.id)??[]).filter(n=>n.level===5).forEach(k=>local.set(k.id,k)))
    const leftH=Math.max(1,rows.length)*58-16, rightH=Math.max(1,local.size)*38-7, seg=Math.max(110,leftH,rightH), top=y, skillY=top+(seg-leftH)/2, knowY=top+(seg-rightH)/2, byActivity=new Map<string,number[]>()
    rows.forEach(({a,s},i)=>{const cy=skillY+i*58+21,sid=`s/${task.id}/${s.id}/${i}`; add(sid,s,4,cy,s.name); byActivity.set(a.id,[...(byActivity.get(a.id)??[]),cy]); edges.push({id:`as/${task.id}/${a.id}/${s.id}/${i}`,source:`a/${task.id}/${a.id}`,target:sid,type:'smoothstep',style:{stroke:'#25adbd',strokeWidth:2.2}}); (children.get(s.id)??[]).filter(n=>n.level===5).forEach((k,ki)=>edges.push({id:`r/${task.id}/${s.id}/${k.id}/${ki}`,source:sid,target:`k/${task.id}/${k.id}`,type:'relation',style:{stroke:'#4fa6bb',strokeWidth:1.65}}))})
    activityList.forEach((a,ai)=>{const ys=byActivity.get(a.id)??[],cy=ys.length?(ys[0]+ys[ys.length-1])/2:top+seg/2,aid=`a/${task.id}/${a.id}`; add(aid,a,3,cy,`${pi+1}-${ti+1}-${ai+1}  ${a.name}`); edges.push({id:`ta/${task.id}/${a.id}`,source:`t/${task.id}`,target:aid,type:'smoothstep',style:{stroke:'#4f90c1',strokeWidth:1.8}})})
    Array.from(local.values()).forEach((k,i)=>add(`k/${task.id}/${k.id}`,k,5,knowY+i*38+15.5,k.name)); const tc=top+seg/2; add(`t/${task.id}`,task,2,tc,`任务${ti+1}\n${task.name}`); edges.push({id:`pt/${project.id}/${task.id}`,source:`p/${project.id}`,target:`t/${task.id}`,type:'smoothstep',style:{stroke:'#2b70ae',strokeWidth:1.9}});centers.push(tc);y+=seg+54
  } const pc=centers.length?(centers[0]+centers[centers.length-1])/2:y; add(`p/${project.id}`,project,1,pc,`项目${pi+1}\n${project.name}`);projectCenters.push(pc); edges.push({id:`cp/${project.id}`,source:`course/${graph.id}`,target:`p/${project.id}`,type:'smoothstep',style:{stroke:'#f17b19',strokeWidth:2}});y+=60 }
  const courseNode: MapNode = { id: `course-${graph.id}`, code: '课程', name: graph.title, description: graph.description, level: 0, order: 0 }; const courseCenter = projectCenters.length ? (projectCenters[0] + projectCenters[projectCenters.length - 1]) / 2 : 40; add(`course/${graph.id}`, courseNode, 0, courseCenter, `课程\n${graph.title}`)
  // Open at the canvas title and layer headers; the map can then be zoomed or panned naturally.
  return {nodes,edges:edges.map(edge => edge.type === 'relation' ? edge : { ...edge, type:'dotted' }),focusY:166}
}

function App() {
  const [graphs, setGraphs] = useState<Graph[]>(() => loadLocal(bridgeSeed)); const [activeId, setActiveId] = useState(graphs[0].id); const [selected, setSelected] = useState<MapNode | null>(null); const [search, setSearch] = useState(''); const [showTable, setShowTable] = useState(false); const [message, setMessage] = useState(''); const fileRef = useRef<HTMLInputElement>(null); const exportRef = useRef<HTMLDivElement>(null)
  const graph = graphs.find(g => g.id === activeId) ?? graphs[0]; const validation = validateGraph(graph); const flow = useMemo(() => taskPartitionLayout(graph), [graph])
  const updateGraph = (next: Graph) => setGraphs(current => { const all = current.map(g => g.id === next.id ? next : g); saveLocal(all); return all })
  const save = () => { const check = validateGraph(graph); if (check.errors.length) { setMessage(`无法保存：${check.errors[0]}`); return } saveLocal(graphs); setMessage('已保存到本机浏览器。配置 Supabase 后可同步至云端。'); setTimeout(() => setMessage(''), 3000) }
  const create = () => { const id = `graph-${Date.now()}`; const next: Graph = { ...bridgeSeed, id, title: '新建能力图谱', description: '请从表格中开始维护节点与关系。', nodes: [], edges: [], updatedAt: new Date().toISOString().slice(0,10) }; setGraphs([...graphs, next]); setActiveId(id); setSelected(null) }
  const duplicate = () => { const id = `graph-${Date.now()}`; const next = structuredClone(graph); next.id = id; next.title = `${graph.title}（副本）`; setGraphs([...graphs, next]); setActiveId(id) }
  const exportImage = async (pdf = false) => {
    if (!exportRef.current) return
    const target = exportRef.current
    const contentWidth = Math.ceil(Math.max(target.clientWidth, ...flow.nodes.map(node => node.position.x + Number(node.style?.width ?? 0))) + 80)
    const contentHeight = Math.ceil(Math.max(target.clientHeight, ...flow.nodes.map(node => node.position.y + Number(node.style?.height ?? 0))) + 80)
    const reactFlow = target.querySelector('.react-flow') as HTMLElement | null
    const renderer = target.querySelector('.react-flow__renderer') as HTMLElement | null
    const viewport = target.querySelector('.react-flow__viewport') as HTMLElement | null
    const hiddenUi = Array.from(target.querySelectorAll<HTMLElement>('.react-flow__controls,.react-flow__minimap,.react-flow__attribution'))
    const saved = [target, reactFlow, renderer, viewport, ...hiddenUi].filter(Boolean).map(element => [element as HTMLElement, (element as HTMLElement).style.cssText] as const)
    try {
      Object.assign(target.style, { position:'fixed', left:'0', top:'0', zIndex:'9999', width:`${contentWidth}px`, height:`${contentHeight}px`, overflow:'visible', background:'#fff' })
      if (reactFlow) Object.assign(reactFlow.style, { width:`${contentWidth}px`, height:`${contentHeight}px`, overflow:'visible' })
      if (renderer) renderer.style.overflow = 'visible'
      if (viewport) viewport.style.transform = 'translate(0px, 0px) scale(1)'
      hiddenUi.forEach(element => { element.style.display = 'none' })
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const dataUrl = await toPng(target, { backgroundColor:'#ffffff', width:contentWidth, height:contentHeight, pixelRatio:1 })
      if (pdf) { const doc = new jsPDF({ orientation:'landscape', unit:'px', format:[1400,800] }); doc.addImage(dataUrl,'PNG',20,20,1360,760); doc.save(`${graph.title}-能力图谱.pdf`) }
      else { const a = document.createElement('a'); a.href = dataUrl; a.download = `${graph.title}-能力图谱.png`; a.click() }
    } finally { saved.forEach(([element, cssText]) => { element.style.cssText = cssText }) }
  }
  const importFile = async (file?: File) => { if (!file) return; const result = await parseExcel(file, graph); if (result.errors.length || !result.graph) { setMessage(`导入失败：${result.errors[0] ?? '文件格式不正确'}`); return } updateGraph(result.graph); setMessage('Excel 已导入并通过校验。') }
  const saveNode = (node: MapNode) => updateGraph({ ...graph, nodes: graph.nodes.some(n => n.id === node.id) ? graph.nodes.map(n => n.id === node.id ? node : n) : [...graph.nodes, node] })
  const highlighted = search.trim() ? flow.nodes.filter(n => (n.data.members as MapNode[]).some(m => `${m.code}${m.name}`.includes(search))).map(n => n.id) : []
  return <div className="app-shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark">能</span><span>能力图谱<br/>工作台</span></div><button className="new-graph" onClick={create}><Plus size={16}/> 新建图谱</button><div className="side-label">我的图谱</div><div className="graph-list">{graphs.map(g => <button key={g.id} onClick={() => { setActiveId(g.id); setSelected(null) }} className={g.id === activeId ? 'graph-entry selected' : 'graph-entry'}><span>{g.title}</span><small>{g.nodes.length} 个节点</small></button>)}</div><div className="sidebar-foot">教研团队工作区<br/><span>公开浏览 · 受邀编辑</span></div></aside>
    <main className="workspace"><header className="topbar"><div><div className="crumb">能力图谱 / {graph.title}</div><h1>{graph.title}</h1></div><div className="top-actions"><label className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索编码或节点"/></label><button onClick={() => setShowTable(true)}><Table2 size={16}/> 维护数据</button><button onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入课程表</button><input ref={fileRef} hidden type="file" accept=".xlsx,.xls" onChange={e => importFile(e.target.files?.[0])}/><button onClick={() => exportExcel(graph)}><FileSpreadsheet size={16}/> Excel</button><button onClick={() => exportImage(false)}><Download size={16}/> PNG</button><button className="primary" onClick={save}><Save size={16}/> 保存</button></div></header>
      <section className="canvas-head"><div><span className="blue-rule"></span><strong>课程大能力图谱</strong><span className="muted">P → T → A → S → Z · 完整节点 · 可缩放查看</span></div><div className="legend">{graph.levels.map(l => <span key={l.id}><i style={{background:l.color}}></i>{l.name}</span>)}</div></section>
      <div className="content-area"><div className="diagram-wrap" ref={exportRef}><div className="map-title">《{graph.title}》课程能力图谱 · 项目一</div><div className="column-labels"><span className="task">教学任务</span><span className="activity">工作流程</span><span className="skill">技能点</span><span className="knowledge">知识点（多对多曲线关联）</span></div><ReactFlow key={`${graph.id}-${graph.updatedAt}-${graph.title}`} nodes={flow.nodes.map(n => ({...n, className: highlighted.includes(n.id) ? 'highlighted' : ''}))} edges={flow.edges} edgeTypes={edgeTypes} nodesDraggable={false} nodesConnectable={false} elementsSelectable onNodeClick={(_, n) => { const members = n.data.members as MapNode[]; setSelected(members[0]) }} defaultViewport={{ x: 26, y: 190 - flow.focusY * 0.6, zoom: 0.6 }} minZoom={0.04} maxZoom={1.6}><Background color="#ffffff" gap={24}/><Controls showInteractive={false}/><MiniMap zoomable pannable nodeColor={n => String(n.style?.borderColor ?? '#0aa6e8')}/></ReactFlow></div>
        <aside className="inspector">{selected ? <><div className="inspector-title"><span>节点详情</span><button onClick={()=>setSelected(null)}><X size={16}/></button></div><div className="node-code" style={{color: graph.levels[selected.level-1].color}}>{selected.code}</div><h2>{selected.name}</h2><p>{selected.description}</p><div className="detail-block"><b>所属层级</b><span>{graph.levels[selected.level-1].name}</span></div><div className="detail-block"><b>上游关联</b>{graph.edges.filter(e=>e.target===selected.id).map(e=>graph.nodes.find(n=>n.id===e.source)).filter(Boolean).map(n=><span key={n!.id}>{n!.code} · {n!.name}</span>)}</div><div className="detail-block"><b>下游关联</b>{graph.edges.filter(e=>e.source===selected.id).map(e=>graph.nodes.find(n=>n.id===e.target)).filter(Boolean).slice(0,7).map(n=><span key={n!.id}>{n!.code} · {n!.name}</span>)}</div><button className="detail-button"><ZoomIn size={16}/> 查看明细分支</button></> : <><PanelRightOpen size={26}/><h2>选择一个节点</h2><p>点击图谱中的节点，查看节点说明及上下游关系。</p><button onClick={duplicate}><Share2 size={16}/> 复制当前图谱</button><button onClick={() => exportImage(true)}><Download size={16}/> 导出 PDF</button></>}</aside></div>
      <footer className="statusbar"><span>节点 {graph.nodes.length} · 关系 {graph.edges.length}</span><span className={validation.errors.length ? 'error' : ''}>{validation.errors.length ? `发现 ${validation.errors.length} 项错误` : validation.warnings.length ? `${validation.warnings.length} 个孤立节点提示` : '结构校验通过'}</span><span>{message}</span></footer>
    </main>{showTable && <Editor graph={graph} onClose={()=>setShowTable(false)} onSave={saveNode} onGraph={updateGraph}/>}</div>
}

function Editor({ graph, onClose, onSave, onGraph }: { graph: Graph; onClose: () => void; onSave: (n: MapNode) => void; onGraph: (g: Graph) => void }) {
  const [level, setLevel] = useState(1); const [draft, setDraft] = useState<MapNode | null>(null); const rows = graph.nodes.filter(n => n.level === level).sort((a,b)=>a.order-b.order)
  const remove = (id: string) => onGraph({ ...graph, nodes: graph.nodes.filter(n=>n.id!==id), edges: graph.edges.filter(e=>e.source!==id && e.target!==id) })
  return <div className="modal-backdrop"><section className="editor"><header><div><span className="blue-rule"></span><strong>维护图谱数据</strong><p>直接在表格中更新节点；关系由“关系”工作表导入或后续维护。</p></div><button onClick={onClose}><X/></button></header><div className="tabs">{graph.levels.map(l=><button className={level===l.id?'active':''} key={l.id} onClick={()=>{setLevel(l.id);setDraft(null)}}>{l.name}</button>)}</div><div className="editor-actions"><button onClick={()=>setDraft({ id:`N${Date.now()}`, code:'', name:'', description:'', level, order: rows.length+1 })}><FolderPlus size={15}/> 新增节点</button><span>{rows.length} 条记录</span></div><div className="table-wrap"><table><thead><tr><th>编码</th><th>名称</th><th>说明</th><th>聚合组</th><th>排序</th><th></th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{row.description}</td><td>{row.group ?? '—'}</td><td>{row.order}</td><td><button onClick={()=>setDraft(row)}>编辑</button><button className="danger" onClick={()=>remove(row.id)}>删除</button></td></tr>)}</tbody></table></div>{draft && <div className="edit-form"><h3>{graph.nodes.some(n=>n.id===draft.id)?'编辑':'新增'}节点</h3><label>编码<input value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value})}/></label><label>名称<input value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>说明<textarea value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><label>主图聚合组<input value={draft.group??''} onChange={e=>setDraft({...draft,group:e.target.value||undefined})}/></label><label>排序<input type="number" value={draft.order} onChange={e=>setDraft({...draft,order:Number(e.target.value)})}/></label><div><button onClick={()=>setDraft(null)}>取消</button><button className="primary" onClick={()=>{onSave(draft);setDraft(null)}}>保存节点</button></div></div>}</section></div>
}
export default App
