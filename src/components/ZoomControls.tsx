import { Box, Slider } from "@mui/material"

type OptionPair<P extends string, T> =
    | ({
        [K in `stretch${Capitalize<P>}`]: T;
    } & {
        [K in `setStretch${Capitalize<P>}`]: (value: T) => void;
    } & {
        [K in `range${Capitalize<P>}`]: [T, T];
    })
    | ({
        [K in `stretch${Capitalize<P>}`]?: T;
    } & {
        [K in `setStretch${Capitalize<P>}`]?: undefined;
    } & {
        [K in `range${Capitalize<P>}`]?: undefined;
    });

type ZoomControlsProps = OptionPair<'x', number> & OptionPair<'y', number>;

/** How much of the left edge the vertical slider takes, so that a desk can draw clear of it. */
export const VERTICAL_SLIDER_WIDTH = 32;

export const ZoomControls = ({ stretchX, setStretchX, rangeX, stretchY, setStretchY, rangeY }: ZoomControlsProps) => {
    return (
        <>
            {(stretchX && rangeX) && (
                <div style={{ minWidth: 200 }}>
                    <Slider
                        aria-label="Horizontal Stretch"
                        valueLabelDisplay="auto"
                        defaultValue={rangeX[0] + (rangeX[1] - rangeX[0]) / 2}
                        step={0.5}
                        min={rangeX[0]} max={rangeX[1]}
                        marks
                        value={stretchX}
                        onChange={(_: Event, value: number | number[]) => setStretchX(value as number)}
                    />
                </div>
            )}

            {(stretchY && rangeY) && (
                <Box sx={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    marginTop: 'auto',
                    marginBottom: 'auto',
                    width: VERTICAL_SLIDER_WIDTH,
                    height: 300,
                }}>
                    <Slider
                        sx={{
                            '& input[type="range"]': {
                                WebkitAppearance: 'slider-vertical',
                            },
                            // Value label right of the thumb: on the left it would be off screen.
                            '& .MuiSlider-valueLabel': {
                                right: 'auto',
                                left: 30,
                                transformOrigin: 'left center',
                                '&::before': { right: 'auto', left: 0 },
                            },
                        }}
                        aria-label="Vertical Stretch"
                        orientation="vertical"
                        valueLabelDisplay="auto"
                        defaultValue={rangeY[0] + (rangeY[1] - rangeY[0]) / 2}
                        step={(rangeY[1] - rangeY[0]) / 10}
                        min={rangeY[0]}
                        max={rangeY[1]}
                        marks
                        value={stretchY}
                        onChange={(_: Event, value: number | number[]) => setStretchY(value as number)}
                    />
                </Box>
            )}
        </>
    )
}
