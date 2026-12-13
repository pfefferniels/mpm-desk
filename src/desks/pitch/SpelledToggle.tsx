import { ToolbarToggle } from '../../components/toolbar/ToolbarButton';

/**
 * Whether a roll draws its notes by their spelling or key by key (see `rows.ts`), as every roll of
 * the Desk offers it.
 */
export const SpelledToggle = ({ spelled, onChange }: { spelled: boolean; onChange: (spelled: boolean) => void }) => (
    <ToolbarToggle
        selected={spelled}
        tooltip="A row per staff position, not per key"
        label="Notes by their spelling"
        onChange={onChange}
    >
        Spelled
    </ToolbarToggle>
);
