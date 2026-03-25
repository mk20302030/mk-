import { CustomIndicator, Bar, Color, PlotHandle, FillHandle, CustomIndicatorOptions, PlotType } from 'metrix';
import { EMA, MACD, SMA } from 'metrix';

// Helper class for SMI (Stochastic Momentum Index)
// This is a custom implementation as SMI is not a built-in Metrix indicator.
// It is placed within the same file to comply with the "single-file" standard.
class SMI extends CustomIndicator {
  private periodK: number;
  private periodD: number;
  private periodSmooth: number;
  private highestHigh: SMA;
  private lowestLow: SMA;
  private range: SMA;
  private relativeRange: SMA;
  private smi: SMA;
  private signal: SMA;
  private prevClose: number = NaN;

  constructor(periodK: number, periodD: number, periodSmooth: number) {
    super({
      // Dummy options for internal indicator
      inputs: {},
      plots: [],
      fills: [],
      hlines: [],
      alerts: []
    });
    this.periodK = periodK; // K period for highest high/lowest low
    this.periodD = periodD; // D period for relative range
    this.periodSmooth = periodSmooth; // Smoothing for SMI and its signal
    this.highestHigh = new SMA(periodK);
    this.lowestLow = new SMA(periodK);
    this.range = new SMA(periodK);
    this.relativeRange = new SMA(periodD);
    this.smi = new SMA(periodSmooth);
    this.signal = new SMA(periodSmooth);
  }

  step(bar: Bar): [number, number] {
    const hh = this.highestHigh.step(bar.high);
    const ll = this.lowestLow.step(bar.low);
    const rangeValue = hh - ll;
    const relativeRangeValue = bar.close - (hh + ll) / 2;

    const rangeSMA = this.range.step(rangeValue);
    const relativeRangeSMA = this.relativeRange.step(relativeRangeValue);

    let smiValue: number;
    if (rangeSMA !== 0) {
      smiValue = (relativeRangeSMA / (rangeSMA / 2)) * 100;
    } else {
      smiValue = 0; // Avoid division by zero
    }

    const finalSMI = this.smi.step(smiValue);
    const signalSMI = this.signal.step(finalSMI);

    this.prevClose = bar.close;
    return [finalSMI, signalSMI];
  }
}

class SqueezeFireConfirm extends CustomIndicator {
  // Indicator inputs
  private fastLength: number;
  private slowLength: number;
  private signalLength: number;
  private ema1Length: number;
  private ema2Length: number;
  private ema3Length: number;
  private smiK: number;
  private smiD: number;
  private smiSmooth: number;
  private squeezeThreshold: number;

  // Internal indicators
  private ema10: EMA;
  private ema20: EMA;
  private ema50: EMA;
  private macd: MACD;
  private smi: SMI;

  // Plot handles
  private closePlot: PlotHandle;
  private buySignalPlot: PlotHandle;
  private sellSignalPlot: PlotHandle;
  private macdPlot: PlotHandle;
  private macdSignalPlot: PlotHandle;
  private macdHistPlot: PlotHandle;
  private smiPlot: PlotHandle;
  private smiSignalPlot: PlotHandle;

  // Fill handle
  private squeezeFill: FillHandle;

  // Previous bar values for change detection
  private prevMacdHist: number = NaN;

  constructor(options: CustomIndicatorOptions) {
    super(options);
    this.defineIndicator('Squeeze Fire Confirm', 'SFC', true); // Overlay on price chart

    // Define inputs
    this.fastLength = this.defineInput('MACD Fast Length', 12, { type: 'Int' }) as number;
    this.slowLength = this.defineInput('MACD Slow Length', 26, { type: 'Int' }) as number;
    this.signalLength = this.defineInput('MACD Signal Length', 9, { type: 'Int' }) as number;
    this.ema1Length = this.defineInput('EMA1 Length', 10, { type: 'Int' }) as number;
    this.ema2Length = this.defineInput('EMA2 Length', 20, { type: 'Int' }) as number;
    this.ema3Length = this.defineInput('EMA3 Length', 50, { type: 'Int' }) as number;
    this.smiK = this.defineInput('SMI %K Length', 10, { type: 'Int' }) as number;
    this.smiD = this.defineInput('SMI %D Length', 20, { type: 'Int' }) as number;
    this.smiSmooth = this.defineInput('SMI Smooth Length', 40, { type: 'Int' }) as number;
    this.squeezeThreshold = this.defineInput('Squeeze Threshold (%)', 5, { type: 'Float', min: 0.1, max: 20 }) as number;

    // Initialize internal indicators
    this.ema10 = new EMA(this.ema1Length);
    this.ema20 = new EMA(this.ema2Length);
    this.ema50 = new EMA(this.ema3Length);
    this.macd = new MACD(this.fastLength, this.slowLength, this.signalLength);
    this.smi = new SMI(this.smiK, this.smiD, this.smiSmooth);

    // Define plots
    this.closePlot = this.definePlot('Close', { color: Color.Gray, type: PlotType.Line, trackPrice: true });
    this.buySignalPlot = this.definePlot('Buy Signal', { color: Color.Green, type: PlotType.Histogram });
    this.sellSignalPlot = this.definePlot('Sell Signal', { color: Color.Red, type: PlotType.Histogram });

    // Sub-panel plots for MACD
    this.macdPlot = this.definePlot('MACD Line', { color: Color.Blue, overlay: false });
    this.macdSignalPlot = this.definePlot('MACD Signal', { color: Color.Orange, overlay: false });
    this.macdHistPlot = this.definePlot('MACD Histogram', { type: PlotType.Histogram, overlay: false });

    // Sub-panel plots for SMI
    this.smiPlot = this.definePlot('SMI', { color: Color.Purple, overlay: false });
    this.smiSignalPlot = this.definePlot('SMI Signal', { color: Color.Red, overlay: false });

    // Define fill for squeeze
    this.squeezeFill = this.defineFill('Squeeze Fill', this.closePlot, this.closePlot, { color: '#FFFF001A' });
  }

  onBar(bar: Bar): void {
    this.bar = bar;

    // Calculate indicator values
    const ema10Val = this.ema10.step(bar.close);
    const ema20Val = this.ema20.step(bar.close);
    const ema50Val = this.ema50.step(bar.close);
    const [macdLine, macdSignal, macdHist] = this.macd.step(bar.close);
    const [smiVal, smiSignalVal] = this.smi.step(bar);

    // Plot main price
    this.closePlot(bar.close);

    // Plot MACD components
    this.macdPlot(macdLine);
    this.macdSignalPlot(macdSignal);

    let macdHistColor = Color.Gray;
    if (!isNaN(macdHist)) {
        if (macdHist > 0) {
            macdHistColor = macdHist > this.prevMacdHist ? Color.Blue : Color.Teal; // Growing vs Shrinking positive
        } else {
            macdHistColor = macdHist < this.prevMacdHist ? Color.Red : Color.Maroon; // Growing vs Shrinking negative
        }
    }
    this.macdHistPlot(macdHist, { color: macdHistColor });

    // Plot SMI components
    this.smiPlot(smiVal);
    this.smiSignalPlot(smiSignalVal);

    // Squeeze detection
    let isSqueeze = false;
    if (!isNaN(ema10Val) && !isNaN(ema50Val) && ema50Val !== 0) {
      const emaSpread = Math.abs(ema10Val - ema50Val) / ema50Val;
      isSqueeze = emaSpread < (this.squeezeThreshold / 100);
    }

    // Initialize signal values
    let buySignal = NaN;
    let sellSignal = NaN;
    let squeezeFillColor: string = '#00000000'; // Fully transparent by default

    // Conditions for Buy Signal
    const trendUp = ema10Val > ema20Val;
    const priceAboveEma10 = bar.close > ema10Val;
    const macdHistFlipUp = macdHist > 0 && this.prevMacdHist <= 0;
    const smiCrossUp = smiVal > smiSignalVal;

    // Conditions for Sell Signal
    const trendDown = ema10Val < ema20Val;
    const priceBelowEma10 = bar.close < ema10Val;
    const macdHistFlipDown = macdHist < 0 && this.prevMacdHist >= 0;
    const smiCrossDown = smiVal < smiSignalVal;

    // Check for buy signal
    if (
      !isNaN(ema10Val) && !isNaN(ema20Val) && !isNaN(macdHist) && !isNaN(smiVal) && !isNaN(smiSignalVal) &&
      trendUp &&
      priceAboveEma10 &&
      macdHistFlipUp &&
      smiCrossUp &&
      isSqueeze // Squeeze must be active or just released
    ) {
      buySignal = bar.low; // Plot signal below the bar
    }

    // Check for sell signal
    if (
      !isNaN(ema10Val) && !isNaN(ema20Val) && !isNaN(macdHist) && !isNaN(smiVal) && !isNaN(smiSignalVal) &&
      trendDown &&
      priceBelowEma10 &&
      macdHistFlipDown &&
      smiCrossDown &&
      isSqueeze // Squeeze must be active or just released
    ) {
      sellSignal = bar.high; // Plot signal above the bar
    }

    // Squeeze fill
    if (isSqueeze) {
        squeezeFillColor = '#FFFF001A'; // 10% transparent yellow
    }
    this.squeezeFill({ color: squeezeFillColor });

    // Plot signals
    this.buySignalPlot(buySignal);
    this.sellSignalPlot(sellSignal);

    // Update previous values
    this.prevMacdHist = macdHist;
  }
}

export default SqueezeFireConfirm;
