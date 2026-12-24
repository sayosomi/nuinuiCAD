import type { SourceLexicalCaption,SourceLexicalCaptionKind } from "../model/sourceLexicalCaptions";
import type { ElementId } from "../types/geometry";
import {
  referencePickCandidateOptionKey,
  type ReferencePickCandidate,
  type ReferencePickCandidateOption,
  type ReferencePickGeometryOption
} from "../model/referencePickCandidates";
import { sourceNumericGeometryPropertySelectors, type NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import { referencePickReferenceKey, referencePickAuthoredText } from "./referencePickProtocol";

export type ReferencePickCandidateMenuHit = {
  candidateElementId: ElementId;
  option: ReferencePickCandidateOption;
  explanation?: ReferencePickCandidateExplanation;
};

export type ReferencePickCandidateExplanation =
  | "individualOccurrence"
  | "allOccurrences"
  | "sourceGeometry";

export type PresentedReferencePickGeometryOption = {
  candidateElementId: ElementId;
  option: ReferencePickGeometryOption;
  explanation: ReferencePickCandidateExplanation;
};

export type ReferencePickCandidatePresentation = {
  primary: readonly PresentedReferencePickGeometryOption[];
  details: readonly PresentedReferencePickGeometryOption[];
};

const presented = (
  candidateElementId: ElementId,
  option: ReferencePickGeometryOption,
  explanation: ReferencePickCandidateExplanation
): PresentedReferencePickGeometryOption => ({
  candidateElementId,
  option,
  explanation
});

/**
 * Classify only compiler/evaluator-authorized geometry options for the real
 * drawable hits supplied by the overlay. Candidate identity groups dedupe
 * locally; equal canonical references on different real hits remain distinct.
 */
export const referencePickCandidatePresentationForHits = (
  hitCandidates: readonly ReferencePickCandidate[]
): ReferencePickCandidatePresentation => {
  const optionsByElementId = new Map<ElementId, ReferencePickGeometryOption[]>();
  const seenByElementId = new Map<ElementId, Set<string>>();

  for (const candidate of hitCandidates) {
    const options = optionsByElementId.get(candidate.elementId) ?? [];
    const seen = seenByElementId.get(candidate.elementId) ?? new Set<string>();
    for (const option of candidate.options) {
      if (option.kind !== "geometry") continue;
      const key = referencePickCandidateOptionKey(option);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push(option);
    }
    optionsByElementId.set(candidate.elementId, options);
    seenByElementId.set(candidate.elementId, seen);
  }

  const primary: PresentedReferencePickGeometryOption[] = [];
  const details: PresentedReferencePickGeometryOption[] = [];

  for (const [candidateElementId, options] of optionsByElementId) {
    const occurrenceIndexes = new Set(options.flatMap(({ reference }) =>
      reference.occurrenceIndex === undefined ? [] : [reference.occurrenceIndex]
    ));
    if (occurrenceIndexes.size === 0) {
      primary.push(...options.map((option) => presented(candidateElementId, option, "sourceGeometry")));
      continue;
    }

    const occurrenceOptions = options.filter((option) => option.reference.occurrenceIndex !== undefined);
    const bulkOptions = options.filter((option) => option.reference.occurrenceIndex === undefined);
    primary.push(...occurrenceOptions.map((option) => presented(candidateElementId, option, "individualOccurrence")));
    details.push(...bulkOptions.map((option) => presented(candidateElementId, option, "allOccurrences")));
  }

  return { primary, details };
};


type BrowseCandidateLeaf = {
  id: string;
  label: string;
  kind: "leaf";
  hit: ReferencePickCandidateMenuHit;
  property?: NumericComputedGeometryProperty;
};

type BrowseCandidateBranch = {
  id: string;
  label: string;
  kind: "branch";
  children: BrowseCandidateNode[];
  explanation?: ReferencePickCandidateExplanation;
  drawableLabel?: string;
  scopeKind?: SourceLexicalCaptionKind;
  labelParts?: readonly {text:string;kind?:SourceLexicalCaptionKind}[];
};

type BrowseCandidateNode = BrowseCandidateBranch | BrowseCandidateLeaf;

/** Flat Copy labels keep their exact canonical text. Only when the
 * typed path proves the complete segmentation do we style its owners. */
const ownerLabelParts=(scopes:readonly SourceLexicalCaption[],leaf:string,label:string)=>{
  if(!scopes.length)return undefined;
  const parts:{text:string;kind?:SourceLexicalCaptionKind}[]=[];
  for(const [index,scope] of scopes.entries()){
    if(index>0)parts.push({text:scopes[index-1]!.kind==="namespace"||scopes[index-1]!.kind==="group"?"::":"."});
    parts.push({text:scope.label,kind:scope.kind});
  }
  const last=scopes.at(-1)!;
  parts.push({text:last.kind==="namespace"||last.kind==="group"?"::":"."},{text:leaf});
  const joined=parts.map(part=>part.text).join("");
  if(label===joined)return parts;
  if(label==="::"+joined)return [{text:"::"},...parts];
  return undefined;
};

export const referencePickBrowseTree = (
  hits: readonly ReferencePickCandidateMenuHit[],
  stagedAuthoredMembers?: true,
  groupLexicalScopes = true
): BrowseCandidateBranch[] => {
  const roots = new Map<string, BrowseCandidateBranch & { candidateElementId: ElementId;scoped?:true }>();
  const branches = new Map<string, BrowseCandidateBranch>();
  const treeRoots: BrowseCandidateBranch[] = [];
  const scopeBranches = new Map<string,BrowseCandidateBranch>();
  const rootCollections = new Map<BrowseCandidateNode[],Array<BrowseCandidateBranch & {candidateElementId:ElementId; scoped?:true}>>();
  const occurrencesByDrawable = new Set(hits.filter(({ option }) => option.reference.occurrenceIndex !== undefined)
    .map(({ candidateElementId, option }) => JSON.stringify([candidateElementId, option.reference.base])));

  for (const hit of hits) {
    const { candidateElementId, option } = hit;
    const { base, occurrenceIndex, authoredMember } = option.reference;
    const rootReference = { base, occurrenceIndex, authoredMember };
    const rootId = JSON.stringify([candidateElementId, referencePickReferenceKey(rootReference)]);
    let root = roots.get(rootId);
    if (!root) {
      const authoredPresentation=option.presentationPath;
      const presentation=groupLexicalScopes?authoredPresentation:undefined;
      let siblings:BrowseCandidateNode[]=treeRoots;
      let parentId:string|null=null;
      for(const scope of presentation?.scopes??[]){
        const id:string=JSON.stringify(["source-scope",parentId,scope.id]);
        let branch=scopeBranches.get(id);
        if(!branch){branch={id,kind:"branch",label:scope.label,scopeKind:scope.kind,children:[]};scopeBranches.set(id,branch);siblings.push(branch);}
        siblings=branch.children;
        parentId=id;
      }
      const leafLabel=authoredPresentation?authoredPresentation.name+(occurrenceIndex===undefined?"":`[${occurrenceIndex}]`):undefined;
      const displayedLabel=presentation?leafLabel!:referencePickAuthoredText(rootReference,undefined,stagedAuthoredMembers);
      const labelParts=!groupLexicalScopes&&authoredPresentation&&leafLabel
        ?ownerLabelParts(authoredPresentation.scopes,leafLabel,displayedLabel):undefined;
      root = {
        id: rootId,
        kind: "branch",
        candidateElementId,
        label:displayedLabel,
        ...(labelParts?{labelParts}:{}),
        ...(presentation ? {scoped:true as const,...(presentation.occurrenceLabel?{drawableLabel:presentation.occurrenceLabel}:{})} : {}),
        explanation: occurrenceIndex !== undefined ? "individualOccurrence"
          : occurrencesByDrawable.has(JSON.stringify([candidateElementId, base])) ? "allOccurrences" : "sourceGeometry",
        children: []
      };
      roots.set(rootId, root);
      siblings.push(root);
      const collection=rootCollections.get(siblings)??[];
      collection.push(root);rootCollections.set(siblings,collection);
    }
    const optionKey = referencePickCandidateOptionKey(option);
    if (option.kind !== "numericProperty") {
      root.children.push({
        id: JSON.stringify([rootId, optionKey]),
        kind: "leaf",
        label: referencePickAuthoredText(option.reference, undefined, stagedAuthoredMembers),
        hit
      });
      continue;
    }
    for (const property of option.properties) {
      const path = property.split(".");
      const leafName = path.pop()!;
      const authoredPath: string[] = [];
      if (stagedAuthoredMembers) {
        for (const selector of sourceNumericGeometryPropertySelectors(property)) {
          if (typeof selector === "number") authoredPath[authoredPath.length - 1] += `[${selector}]`;
          else authoredPath.push(`#${selector}`);
        }
      }
      let parent: BrowseCandidateBranch = root;
      for (const [index, segment] of path.entries()) {
        const id = JSON.stringify([parent.id, segment]);
        let branch = branches.get(id);
        if (!branch) {
          branch = { id, kind: "branch", label: authoredPath[index] ?? segment, children: [] };
          parent.children.push(branch);
          branches.set(id, branch);
        }
        parent = branch;
      }
      parent.children.push({
        id: JSON.stringify([rootId, optionKey, property]),
        kind: "leaf",
        label: authoredPath.at(-1) ?? (path.length ? `.${leafName}` : leafName),
        hit,
        property
      });
    }
  }

  for(const collection of rootCollections.values()){
    const labelCounts=new Map<string,number>();
    const labelRanks=new Map<string,number>();
    const detailCounts=new Map<string,number>();
    for(const {label,drawableLabel} of collection){
      labelCounts.set(label,(labelCounts.get(label)??0)+1);
      const key=JSON.stringify([label,drawableLabel??""]);
      detailCounts.set(key,(detailCounts.get(key)??0)+1);
    }
    for(const root of collection){
      if((labelCounts.get(root.label)??0)<=1)continue;
      if(!root.scoped){root.drawableLabel=root.candidateElementId;continue;}
      const rank=(labelRanks.get(root.label)??0)+1;labelRanks.set(root.label,rank);
      const key=JSON.stringify([root.label,root.drawableLabel??""]);
      if(!root.drawableLabel)root.drawableLabel=`#${rank}`;
      else if((detailCounts.get(key)??0)>1)root.drawableLabel+=` · #${rank}`;
    }
  }
  return treeRoots;
};

export type ReferencePickBrowseRow = {
  node: BrowseCandidateNode;
  level: number;
  position: number;
  siblingCount: number;
  parentId?: string;
  heading?: Pick<BrowseCandidateBranch, "id" | "label" | "labelParts">;
};

export const visibleReferencePickBrowseRows = (
  roots: readonly BrowseCandidateNode[],
  expanded: ReadonlySet<string>
): ReferencePickBrowseRow[] => {
  const rows: ReferencePickBrowseRow[] = [];
  const append = (nodes: readonly BrowseCandidateNode[], level: number, parentId?: string) => {
    nodes.forEach((node, index) => {
      rows.push({ node, level, position: index + 1, siblingCount: nodes.length, parentId });
      if (node.kind === "branch" && expanded.has(node.id)) append(node.children, level + 1, node.id);
    });
  };
  append(roots, 1);
  return rows;
};

/** Copy keeps the canonical root as a heading, not as a selectable tree row. */
export const visibleReferenceCopyRows = (
  roots: readonly BrowseCandidateBranch[],
  expanded: ReadonlySet<string>,
  bodyLabel: string
): ReferencePickBrowseRow[] => roots.flatMap(root => {
  const children = root.children.map(node => {
    if (node.kind !== "leaf" || node.property !== undefined) return node;
    return { ...node, label: node.hit.option.reference.pointKey ?? bodyLabel };
  });
  return visibleReferencePickBrowseRows(children, expanded).map(row => ({
    ...row,
    heading: { id: root.id, label: root.label, labelParts: root.labelParts }
  }));
});
