// Preserve Google Docs content without assuming that one paragraph is one line.
// Unknown structural elements are surfaced for review, never silently ignored.
export type AgendaBlock = {
  kind: "paragraph" | "unsupported";
  text: string;
  listId?: string;
  nestingLevel?: number;
  path: string;
};
export type ParsedAgenda = { blocks: AgendaBlock[]; warnings: string[] };

export function parseAgendaDocument(document: any): ParsedAgenda {
  const blocks: AgendaBlock[] = [];
  const warnings: string[] = [];
  const warn = (path: string, message: string) => warnings.push(`${path}: ${message}`);
  function visit(content: any, path: string) {
    if (!Array.isArray(content)) { warn(path, "Missing document content"); return; }
    content.forEach((item: any, i: number) => {
      const at = `${path}/${i}`;
      if (item?.paragraph) {
        const para = item.paragraph;
        let text = "";
        if (!Array.isArray(para.elements)) warn(at, "Missing paragraph elements");
        for (const el of para.elements || []) {
          if (typeof el?.textRun?.content === "string") text += el.textRun.content;
          else { warn(at, "Unsupported paragraph element"); blocks.push({kind:"unsupported",text:"",path:at}); }
        }
        blocks.push({kind:"paragraph",text,listId:para.bullet?.listId,
          nestingLevel:para.bullet ? (para.bullet.nestingLevel ?? 0) : undefined,path:at});
      } else if (item?.table) {
        warn(at, "Table requires review");
        for (const [r,row] of (item.table.tableRows || []).entries())
          for (const [c,cell] of (row.tableCells || []).entries()) visit(cell.content,`${at}/row/${r}/cell/${c}`);
      } else if (!item?.sectionBreak) {
        warn(at, "Unsupported structural element"); blocks.push({kind:"unsupported",text:"",path:at});
      }
    });
  }
  const tabs = Array.isArray(document?.tabs) ? document.tabs : [];
  if (tabs.length) {
    function visitTabs(tabs: any[], path: string) {
      for (const [i,tab] of tabs.entries()) {
        const at=`${path}/${i}`;
        visit(tab?.documentTab?.body?.content ?? tab?.body?.content,at);
        if (Array.isArray(tab?.childTabs)) visitTabs(tab.childTabs,`${at}/children`);
      }
    }
    visitTabs(tabs,"tab");
  } else visit(document?.body?.content,"body");
  return {blocks,warnings};
}
