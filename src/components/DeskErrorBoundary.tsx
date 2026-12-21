import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert, AlertTitle, Button, Stack } from '@mui/material';

interface Props {
    /** A change of key clears a caught error. */
    resetKey: string;
    children: ReactNode;
}

interface State {
    error: Error | null;
}

/**
 * Shows an error thrown by the desk inside it, with a retry, in place of the desk. Wrap the desk
 * slot only, so that the app bar and its Save survive a crash.
 */
export class DeskErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidUpdate(previous: Props) {
        if (previous.resetKey !== this.props.resetKey && this.state.error) {
            this.setState({ error: null });
        }
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('The desk threw:', error, info.componentStack);
    }

    render() {
        const { error } = this.state;
        if (!error) return this.props.children;

        return (
            <Alert severity="error" sx={{ m: 2 }}>
                <AlertTitle>This desk could not draw</AlertTitle>
                <Stack spacing={1} alignItems="flex-start">
                    <span>Your work is still loaded. Save it.</span>
                    <code style={{ fontSize: 12, opacity: 0.8 }}>{error.message}</code>
                    <Button size="small" onClick={() => this.setState({ error: null })}>
                        Try again
                    </Button>
                </Stack>
            </Alert>
        );
    }
}
