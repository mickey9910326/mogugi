import { condNameMap } from '@/store';
import { ccParamRows } from '@/lib/ccParamSpecs';
import { fmtCoveragePct, type CcValueSummary } from '@/lib/ccValues';
import { ccName } from '@/lib/util';

/** The text of a CC tooltip: name, highest readings and coverage. */
export function ccTipText(id: number, s: CcValueSummary | undefined, hint = ''): string {
    const rows = s ? ccParamRows(id, s.values).map(r => (r.label === null ? `${r.key}　${r.value}` : `${r.label}　${r.value}　${r.key}`)) : [];
    return [
        `${ccName(condNameMap.value, id)}　${id}`,
        ...(s ? [...rows, `覆蓋率　${fmtCoveragePct(s.coveragePct)}`] : ['這場沒有觸發']),
        ...(hint ? [hint] : []),
    ].join('\n');
}
