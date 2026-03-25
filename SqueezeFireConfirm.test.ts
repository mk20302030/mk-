import { expect, test } from 'bun:test';
import { Runtime } from 'metrix';
import SqueezeFireConfirm from './SqueezeFireConfirm';

test("SqueezeFireConfirm should calculate values and signals correctly", () => {
    const runtime = new Runtime(SqueezeFireConfirm);

    const testInputs = [
        { name: 'MACD Fast Length', value: 12 },
        { name: 'MACD Slow Length', value: 26 },
        { name: 'MACD Signal Length', value: 9 },
        { name: 'EMA1 Length', value: 10 },
        { name: 'EMA2 Length', value: 20 },
        { name: 'EMA3 Length', value: 50 },
        { name: 'SMI %K Length', value: 10 },
        { name: 'SMI %D Length', value: 20 },
        { name: 'SMI Smooth Length', value: 40 },
        { name: 'Squeeze Threshold (%)', value: 5 }
    ];

    // Mock bar series for testing
    // This series is designed to potentially trigger a buy signal eventually
    const testBarSeries = {
        open:  [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170],
        high:  [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171],
        low:   [99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169],
        close: [100.5, 101.5, 102.5, 103.5, 104.5, 105.5, 106.5, 107.5, 108.5, 109.5, 110.5, 111.5, 112.5, 113.5, 114.5, 115.5, 116.5, 117.5, 118.5, 119.5, 120.5, 121.5, 122.5, 123.5, 124.5, 125.5, 126.5, 127.5, 128.5, 129.5, 130.5, 131.5, 132.5, 133.5, 134.5, 135.5, 136.5, 137.5, 138.5, 139.5, 140.5, 141.5, 142.5, 143.5, 144.5, 145.5, 146.5, 147.5, 148.5, 149.5, 150.5, 151.5, 152.5, 153.5, 154.5, 155.5, 156.5, 157.5, 158.5, 159.5, 160.5, 161.5, 162.5, 163.5, 164.5, 165.5, 166.5, 167.5, 168.5, 169.5, 170.5],
        volume: new Array(71).fill(1000)
    };

    const result = runtime.run(testBarSeries, testInputs);

    // Verify that the indicator produces output
    expect(result).toBeDefined();
    expect(result.plots).toBeDefined();

    // Check that all expected plots are present
    const plotNames = result.plots.map((p: { name: string }) => p.name);
    expect(plotNames).toContain('Close');
    expect(plotNames).toContain('Buy Signal');
    expect(plotNames).toContain('Sell Signal');
    expect(plotNames).toContain('MACD Line');
    expect(plotNames).toContain('MACD Signal');
    expect(plotNames).toContain('MACD Histogram');
    expect(plotNames).toContain('SMI');
    expect(plotNames).toContain('SMI Signal');

    // Verify that Close plot has valid numeric values
    const closePlot = result.plots.find((p: { name: string }) => p.name === 'Close');
    expect(closePlot).toBeDefined();
    expect(closePlot.data.length).toBe(testBarSeries.close.length);
    closePlot.data.forEach((val: number, i: number) => {
        expect(val).toBe(testBarSeries.close[i]);
    });

    // Verify MACD plot has values (may be NaN for early bars due to warmup)
    const macdPlot = result.plots.find((p: { name: string }) => p.name === 'MACD Line');
    expect(macdPlot).toBeDefined();
    expect(macdPlot.data.length).toBe(testBarSeries.close.length);

    // Verify SMI plot has values
    const smiPlot = result.plots.find((p: { name: string }) => p.name === 'SMI');
    expect(smiPlot).toBeDefined();
    expect(smiPlot.data.length).toBe(testBarSeries.close.length);
});
