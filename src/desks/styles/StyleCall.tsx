import { Typography, type SxProps } from '@mui/material';
import { useEditable } from '../../hooks/Editing';
import type { Call } from '../../model/Work';
import { SingleCall } from '../kit/SingleCall';

interface StyleButtonsProps {
    /** Insert's label. */
    label: string;
    /** The chain's style call, where it holds one (`useTolerances`). */
    held: Call | undefined;
    onInsert: () => void;
    /** Why Insert is dead though no call is held. */
    unavailable?: string;
}

/** Insert and Remove Style for the document's one style call of a kind. */
export const StyleButtons = ({ label, held, onInsert, unavailable }: StyleButtonsProps) => (
    <SingleCall
        primary
        held={held}
        insert={{ label, held: 'Already stylized' }}
        remove={{ label: 'Remove Style', absent: 'Not stylized' }}
        onInsert={onInsert}
        unavailable={unavailable}
    />
);

interface ToleranceNoteProps {
    held: Call | undefined;
    /** The tolerances the held call states, as the viewer reads them after "Stylized: ". */
    stated: string;
    sx?: SxProps;
}

/**
 * What the tolerances are: in the viewer, the ones the chain stylized with or that it stylized
 * nothing; in the editor, that a held call fixes the sliders.
 */
export const ToleranceNote = ({ held, stated, sx }: ToleranceNoteProps) => {
    const editable = useEditable();
    const note = editable
        ? held && 'Remove Style to change the tolerances.'
        : held
          ? `Stylized: ${stated}`
          : 'Not stylized: clustered at the default tolerances';
    return (
        note && (
            <Typography variant='body2' color='text.secondary' sx={sx}>
                {note}
            </Typography>
        )
    );
};
