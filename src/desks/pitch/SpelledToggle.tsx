import { ToolbarToggle } from '../../components/toolbar/ToolbarButton';

/**
 * Whether a roll draws its notes by their spelling or key by key (see `rows.ts`), as every roll of
 * the Desk offers it.
 */
export const SpelledToggle = ({ spelled, onChange }: { spelled: boolean; onChange: (spelled: boolean) => void }) => (
    <ToolbarToggle
        selected={spelled}
        tooltip="Draw the notes by their spelling, a row to each staff position and both hands on one system, or key by key"
        label="Notes by their spelling"
        onChange={onChange}
    >
        Spelled
    </ToolbarToggle>
);
