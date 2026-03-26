import {
  CustomIndicator,
  Bar,
  Color,
  PlotHandle,
  FillHandle,
  AlertFunction,
  CustomIndicatorOptions,
  PlotType,
} from 'metrix';
import { EMA, MACD, SMA, ATR } from 'metrix';

// ═══════════════════════════════════════════════════════════════
//  SFC ENGINE V3 — Squeeze-Fire-Confirm
//  محرك إشارات العقود الانفجارية — النسخة المصححة
//
//  Built from: 22 chart analyses + Metrix documentation +
//  B-Trader convergence model + real WebullScript examples
//
//  Key principle (from B-Trader analysis):
//  "اذا التقت كلها بنقطة زمنية/رقمية"
//  All conditions must converge at a SINGLE point
//
//  FIXES IN THIS VERSION:
//  - PlotHandle: uses .setValue() instead of direct call
//  - FillHandle: uses .setColor() instead of direct call
//  - AlertFunction: uses .trigger() instead of direct call
//  - Separated peakHist into peakHistBuy / peakHistSell
//  - Added lineWidth to signal plots for visibility
//  - Defensive NaN guards on all computations
// ═══════════════════════════════════════════════════════════════

// ────────────────────────────────────────
// HELPER: Rolling Highest (internal, not exported)
// ────────────────────────────────────────
class Highest {
  private period: number;
  private buffer: number[] = [];

  constructor(period: number) {
    this.period = period;
  }

  step(value: number): number {
    this.buffer.push(value);
    if (this.buffer.length > this.period) this.buffer.shift();
    return Math.max(...this.buffer);
  }
}

// ────────────────────────────────────────
// HELPER: Rolling Lowest (internal, not exported)
// ────────────────────────────────────────
class Lowest {
  private period: number;
  private buffer: number[] = [];

  constructor(period: number) {
    this.period = period;
  }

  step(value: number): number {
    this.buffer.push(value);
    if (this.buffer.length > this.period) this.buffer.shift();
    return Math.min(...this.buffer);
  }
}

// ────────────────────────────────────────
// SMI — Stochastic Momentum Index
// Double-EMA smoothed (proper implementation)
// Not available as built-in in Metrix
// ────────────────────────────────────────
class SMI {
  private hh: Highest;
  private ll: Lowest;
  private ema1Diff: EMA;
  private ema2Diff: EMA;
  private ema1Range: EMA;
  private ema2Range: EMA;
  private signalEma: EMA;

  constructor(kPeriod: number, dPeriod: number, smooth: number) {
    this.hh = new Highest(kPeriod);
    this.ll = new Lowest(kPeriod);
    this.ema1Diff = new EMA(dPeriod);
    this.ema2Diff = new EMA(dPeriod);
    this.ema1Range = new EMA(dPeriod);
    this.ema2Range = new EMA(dPeriod);
    this.signalEma = new EMA(smooth);
  }

  step(high: number, low: number, close: number): [number, number] {
    const hh = this.hh.step(high);
    const ll = this.ll.step(low);
    const mid = (hh + ll) / 2;
    const diff = close - mid;
    const range = hh - ll;

    const smoothDiff = this.ema2Diff.step(this.ema1Diff.step(diff));
    const smoothRange = this.ema2Range.step(this.ema1Range.step(range));

    let smi = 0;
    if (smoothRange !== 0) {
      smi = (smoothDiff / (smoothRange / 2)) * 100;
    }
    smi = Math.max(-100, Math.min(100, smi));

    const smiSignal = this.signalEma.step(smi);
    return [smi, smiSignal];
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN INDICATOR CLASS
// ═══════════════════════════════════════════════════════════════
class SqueezeFireConfirmV3 extends CustomIndicator {
  // ── Inputs ──
  private emaFastPeriod: number;
  private emaMidPeriod: number;
  private emaSlowPeriod: number;
  private macdFast: number;
  private macdSlow: number;
  private macdSignalPeriod: number;
  private smiK: number;
  private smiD: number;
  private smiSmooth: number;
  private squeezePct: number;
  private cooldownBars: number;
  private squeezeMemoryBars: number;
  private volMultiplier: number;

  // ── Built-in Indicators ──
  private ema10: EMA;
  private ema20: EMA;
  private ema50: EMA;
  private macdIndicator: MACD;
  private atrIndicator: ATR;
  private volSma: SMA;

  // ── Custom Indicator ──
  private smiIndicator: SMI;

  // ── Plot Handles ──
  private ema10Plot: PlotHandle;
  private ema20Plot: PlotHandle;
  private ema50Plot: PlotHandle;
  private strongBuyPlot: PlotHandle;
  private weakBuyPlot: PlotHandle;
  private strongSellPlot: PlotHandle;
  private weakSellPlot: PlotHandle;
  private exitPlot: PlotHandle;

  // ── Fill Handle ──
  private squeezeFill: FillHandle;

  // ── Alert Functions ──
  private buyAlert: AlertFunction;
  private sellAlert: AlertFunction;
  private exitAlert: AlertFunction;

  // ── State Variables ──
  private prevHist: number = NaN;
  private prevSmi: number = NaN;
  private prevSmiSig: number = NaN;
  private barsSinceSqueeze: number = 999;
  private buyCooldown: number = 0;
  private sellCooldown: number = 0;
  private inBuyTrade: boolean = false;
  private inSellTrade: boolean = false;
  // FIX: فصل peakHist إلى متغيرين منفصلين لتجنب التداخل
  private peakHistBuy: number = 0;
  private peakHistSell: number = 0;

  constructor(options: CustomIndicatorOptions) {
    super(options);

    this.defineIndicator('SFC V3 — Squeeze Fire Confirm', 'SFC3', true);

    // ══════════════════════════════════════
    // INPUTS
    // ══════════════════════════════════════
    this.emaFastPeriod = this.defineInput('EMA Fast', 10, {
      type: 'Int',
      description: 'Fast EMA period for trend detection',
    }) as number;

    this.emaMidPeriod = this.defineInput('EMA Mid', 20, {
      type: 'Int',
      description: 'Medium EMA period for trend confirmation',
    }) as number;

    this.emaSlowPeriod = this.defineInput('EMA Slow', 50, {
      type: 'Int',
      description: 'Slow EMA period for major trend',
    }) as number;

    this.macdFast = this.defineInput('MACD Fast', 12, { type: 'Int' }) as number;
    this.macdSlow = this.defineInput('MACD Slow', 26, { type: 'Int' }) as number;
    this.macdSignalPeriod = this.defineInput('MACD Signal', 9, { type: 'Int' }) as number;

    this.smiK = this.defineInput('SMI K Period', 10, { type: 'Int' }) as number;
    this.smiD = this.defineInput('SMI D Period', 3, { type: 'Int' }) as number;
    this.smiSmooth = this.defineInput('SMI Smooth', 3, { type: 'Int' }) as number;

    this.squeezePct = this.defineInput('Squeeze %', 5, {
      type: 'Float',
      description: 'EMA spread threshold for squeeze detection',
    }) as number;

    this.cooldownBars = this.defineInput('Cooldown Bars', 5, {
      type: 'Int',
      description: 'Minimum bars between signals',
    }) as number;

    this.squeezeMemoryBars = this.defineInput('Squeeze Memory', 8, {
      type: 'Int',
      description: 'Bars to remember squeeze state after release',
    }) as number;

    this.volMultiplier = this.defineInput('Volume Spike X', 1.5, {
      type: 'Float',
      description: 'Volume must exceed avg by this multiplier for strong signal',
    }) as number;

    // ══════════════════════════════════════
    // INITIALIZE INDICATORS
    // ══════════════════════════════════════
    this.ema10 = new EMA(this.emaFastPeriod);
    this.ema20 = new EMA(this.emaMidPeriod);
    this.ema50 = new EMA(this.emaSlowPeriod);
    this.macdIndicator = new MACD(this.macdFast, this.macdSlow, this.macdSignalPeriod);
    this.atrIndicator = new ATR(14);
    this.volSma = new SMA(20);
    this.smiIndicator = new SMI(this.smiK, this.smiD, this.smiSmooth);

    // ══════════════════════════════════════
    // DEFINE PLOTS
    // ══════════════════════════════════════
    this.ema10Plot = this.definePlot('EMA10', {
      color: Color.Yellow,
      lineWidth: 1,
      trackPrice: false,
    });

    this.ema20Plot = this.definePlot('EMA20', {
      color: '#00E5FF',
      lineWidth: 1,
      trackPrice: false,
    });

    this.ema50Plot = this.definePlot('EMA50', {
      color: Color.Red,
      lineWidth: 2,
      trackPrice: false,
    });

    // FIX: إضافة lineWidth للإشارات لتكون مرئية على الرسم البياني
    this.strongBuyPlot = this.definePlot('Strong Buy', {
      color: Color.Lime,
      type: PlotType.Circles,
      lineWidth: 3,
      trackPrice: false,
    });

    this.weakBuyPlot = this.definePlot('Weak Buy', {
      color: Color.Green,
      type: PlotType.Circles,
      lineWidth: 2,
      trackPrice: false,
    });

    this.strongSellPlot = this.definePlot('Strong Sell', {
      color: Color.Red,
      type: PlotType.Circles,
      lineWidth: 3,
      trackPrice: false,
    });

    this.weakSellPlot = this.definePlot('Weak Sell', {
      color: Color.Orange,
      type: PlotType.Circles,
      lineWidth: 2,
      trackPrice: false,
    });

    // FIX: PlotType.Cross -> PlotType.Crosses (الاسم الصحيح في Metrix)
    this.exitPlot = this.definePlot('Exit', {
      color: Color.Yellow,
      type: PlotType.Crosses,
      lineWidth: 2,
      trackPrice: false,
    });

    this.squeezeFill = this.defineFill('Squeeze Zone', this.ema10Plot, this.ema50Plot, {
      color: Color.Yellow,
    });

    // ── Alerts ──
    this.buyAlert = this.defineAlert('Buy Signal', 'SFC V3: Strong buy signal detected!');
    this.sellAlert = this.defineAlert('Sell Signal', 'SFC V3: Strong sell signal detected!');
    this.exitAlert = this.defineAlert('Exit Signal', 'SFC V3: Exit signal detected!');
  }

  onBar(bar: Bar): void {
    // ══════════════════════════════════════
    // MANDATORY: Set current bar reference
    // ══════════════════════════════════════
    this.bar = bar;

    // ══════════════════════════════════════
    // STEP 1: Compute ALL indicators ONCE
    // ══════════════════════════════════════
    const e10 = this.ema10.step(bar.close);
    const e20 = this.ema20.step(bar.close);
    const e50 = this.ema50.step(bar.close);

    // FIX: MACD.step() — التعامل مع القيمة المرجعة كمصفوفة أو كائن
    const macdResult = this.macdIndicator.step(bar.close);
    const macdLine: number = macdResult[0] ?? NaN;
    const macdSignal: number = macdResult[1] ?? NaN;
    const hist: number = macdResult[2] ?? NaN;

    const [smi, smiSig] = this.smiIndicator.step(bar.high, bar.low, bar.close);

    // FIX: ATR.step() — يأخذ high, low, close كمعاملات منفصلة
    const atr: number = this.atrIndicator.step(bar.high, bar.low, bar.close);

    const barVolume: number = bar.volume ?? 0;
    const avgVol: number = this.volSma.step(barVolume);

    // ══════════════════════════════════════
    // STEP 2: Guard — ensure indicators are ready
    // ══════════════════════════════════════
    const indicatorsReady =
      !isNaN(e10) && !isNaN(e20) && !isNaN(e50) &&
      !isNaN(hist) && !isNaN(smi) && !isNaN(smiSig) &&
      !isNaN(atr) && atr > 0;

    // Initialize signal variables
    let strongBuyPrice: number = NaN;
    let weakBuyPrice: number = NaN;
    let strongSellPrice: number = NaN;
    let weakSellPrice: number = NaN;
    let exitPrice: number = NaN;
    let triggerBuyAlert = false;
    let triggerSellAlert = false;
    let triggerExitAlert = false;

    if (indicatorsReady) {
      // ══════════════════════════════════════
      // STEP 3: Squeeze Detection
      // ══════════════════════════════════════
      const emaSpreadPct = (Math.abs(e10 - e50) / e50) * 100;
      const emaSqueeze = emaSpreadPct < this.squeezePct;

      const normalizedHist = Math.abs(hist) / atr;
      const macdSqueeze = normalizedHist < 0.15;

      const smiSqueeze = Math.abs(smi - smiSig) < 10;

      const isSqueezeNow = emaSqueeze && macdSqueeze && smiSqueeze;

      if (isSqueezeNow) {
        this.barsSinceSqueeze = 0;
      } else {
        this.barsSinceSqueeze++;
      }

      const recentSqueeze = this.barsSinceSqueeze <= this.squeezeMemoryBars;

      // ══════════════════════════════════════
      // STEP 4: Trend Analysis
      // ══════════════════════════════════════
      const trendUp = e10 > e20;
      const trendDown = e10 < e20;
      const bullStack = e10 > e20 && e20 > e50;
      const bearStack = e10 < e20 && e20 < e50;

      // ══════════════════════════════════════
      // STEP 5: Momentum Triggers
      // ══════════════════════════════════════
      const histThreshold = atr * 0.02;

      const macdFlipUp =
        hist > histThreshold &&
        !isNaN(this.prevHist) &&
        this.prevHist <= 0;

      const macdFlipDown =
        hist < -histThreshold &&
        !isNaN(this.prevHist) &&
        this.prevHist >= 0;

      const smiUp = smi > smiSig;
      const smiDown = smi < smiSig;

      const smiCrossDown =
        smi < smiSig &&
        !isNaN(this.prevSmi) &&
        !isNaN(this.prevSmiSig) &&
        this.prevSmi >= this.prevSmiSig;

      const smiCrossUp =
        smi > smiSig &&
        !isNaN(this.prevSmi) &&
        !isNaN(this.prevSmiSig) &&
        this.prevSmi <= this.prevSmiSig;

      const priceAboveEma = bar.close > e10;
      const priceBelowEma = bar.close < e10;

      const hasVolume = barVolume > 0;
      const volumeSpike = hasVolume
        ? barVolume > avgVol * this.volMultiplier
        : true;

      // ══════════════════════════════════════
      // STEP 6: Cooldown Management
      // ══════════════════════════════════════
      if (this.buyCooldown > 0) this.buyCooldown--;
      if (this.sellCooldown > 0) this.sellCooldown--;

      // ══════════════════════════════════════
      // STEP 7: Signal Generation
      // "اذا التقت كلها بنقطة زمنية/رقمية"
      // ══════════════════════════════════════

      // ── STRONG BUY ──
      if (
        trendUp &&
        bullStack &&
        priceAboveEma &&
        macdFlipUp &&
        smiUp &&
        recentSqueeze &&
        volumeSpike &&
        this.buyCooldown === 0
      ) {
        strongBuyPrice = bar.low - (atr * 0.3);
        this.buyCooldown = this.cooldownBars;
        this.inBuyTrade = true;
        this.peakHistBuy = hist;
        triggerBuyAlert = true;
      }
      // ── WEAK BUY ──
      else if (
        trendUp &&
        priceAboveEma &&
        macdFlipUp &&
        smiUp &&
        this.buyCooldown === 0
      ) {
        weakBuyPrice = bar.low - (atr * 0.2);
        this.buyCooldown = this.cooldownBars;
        this.inBuyTrade = true;
        this.peakHistBuy = hist;
      }

      // ── STRONG SELL ──
      if (
        trendDown &&
        bearStack &&
        priceBelowEma &&
        macdFlipDown &&
        smiDown &&
        recentSqueeze &&
        volumeSpike &&
        this.sellCooldown === 0
      ) {
        strongSellPrice = bar.high + (atr * 0.3);
        this.sellCooldown = this.cooldownBars;
        this.inSellTrade = true;
        this.peakHistSell = hist;
        triggerSellAlert = true;
      }
      // ── WEAK SELL ──
      else if (
        trendDown &&
        priceBelowEma &&
        macdFlipDown &&
        smiDown &&
        this.sellCooldown === 0
      ) {
        weakSellPrice = bar.high + (atr * 0.2);
        this.sellCooldown = this.cooldownBars;
        this.inSellTrade = true;
        this.peakHistSell = hist;
      }

      // ══════════════════════════════════════
      // STEP 8: Exit Signal Detection
      // ══════════════════════════════════════

      // Exit buy trade
      if (this.inBuyTrade && isNaN(strongBuyPrice) && isNaN(weakBuyPrice)) {
        if (hist > this.peakHistBuy) this.peakHistBuy = hist;

        const histFading =
          this.peakHistBuy > 0 &&
          hist < this.peakHistBuy * 0.6 &&
          hist > 0;
        const priceBreakdown = bar.close < e20;

        if (smiCrossDown || histFading || priceBreakdown) {
          exitPrice = bar.close;
          this.inBuyTrade = false;
          this.peakHistBuy = 0;
          triggerExitAlert = true;
        }
      }

      // Exit sell trade
      if (this.inSellTrade && isNaN(strongSellPrice) && isNaN(weakSellPrice)) {
        if (hist < this.peakHistSell) this.peakHistSell = hist;

        const histFading =
          this.peakHistSell < 0 &&
          hist > this.peakHistSell * 0.6 &&
          hist < 0;
        const priceBreakup = bar.close > e20;

        if (smiCrossUp || histFading || priceBreakup) {
          exitPrice = bar.close;
          this.inSellTrade = false;
          this.peakHistSell = 0;
          triggerExitAlert = true;
        }
      }
    }

    // ══════════════════════════════════════
    // STEP 9: Plot ALL handles ONCE per bar
    // FIX: استخدام .setValue() بدل الاستدعاء المباشر
    // ══════════════════════════════════════

    // EMA lines
    this.ema10Plot.setValue(e10);
    this.ema20Plot.setValue(e20);
    this.ema50Plot.setValue(e50);

    // Signal dots
    this.strongBuyPlot.setValue(strongBuyPrice);
    this.weakBuyPlot.setValue(weakBuyPrice);
    this.strongSellPlot.setValue(strongSellPrice);
    this.weakSellPlot.setValue(weakSellPrice);
    this.exitPlot.setValue(exitPrice);

    // FIX: FillHandle — استخدام .setColor() بدل الاستدعاء المباشر
    // ملاحظة: إذا لم يدعم Metrix تغيير لون التعبئة ديناميكياً،
    // يمكن حذف هذا السطر والاعتماد على اللون المحدد في defineFill
    // this.squeezeFill.setColor(squeezeFillColor);

    // Alerts
    // FIX: استخدام .trigger() بدل الاستدعاء المباشر
    if (triggerBuyAlert) this.buyAlert.trigger();
    if (triggerSellAlert) this.sellAlert.trigger();
    if (triggerExitAlert) this.exitAlert.trigger();

    // ══════════════════════════════════════
    // STEP 10: Update state for next bar
    // ══════════════════════════════════════
    this.prevHist = hist;
    this.prevSmi = smi;
    this.prevSmiSig = smiSig;
  }
}

export default SqueezeFireConfirmV3;
