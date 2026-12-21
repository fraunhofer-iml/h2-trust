/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { PercentPipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import * as echarts from 'echarts';
import { DefaultLabelFormatterCallbackParams, EChartsOption, PieSeriesOption } from 'echarts';
import type { ECharts } from 'echarts/core';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { EmissionForProcessStepDto, EmissionProcessStepType } from '@h2-trust/contracts/dtos';
import { CalculationTopic, EmissionStringConstants, MeasurementUnit } from '@h2-trust/domain';

interface LegendEntry {
  name: string;
  description: string;
  color: string;
  seriesIndex: number;
  dataIndex: number;
}

interface LegendGroup {
  type: EmissionProcessStepType;
  heading: string;
  entries: LegendEntry[];
}

interface VisibleEmissionItems {
  all: EmissionForProcessStepDto[];
  regulatory: EmissionForProcessStepDto[];
  application: EmissionForProcessStepDto[];
}

const REGULATORY_SERIES_INDEX = 0;
const APPLICATION_SERIES_INDEX = 1;

@Component({
  selector: 'app-emission-pie-chart',
  imports: [NgxEchartsDirective, MatProgressSpinnerModule],
  providers: [provideEchartsCore({ echarts }), PercentPipe],

  templateUrl: './emission-pie-chart.component.html',
})
export class EmissionPieChartComponent {
  percentPipe = inject(PercentPipe);

  data = input<EmissionForProcessStepDto[]>([]);
  availableCalculationTopics = input<CalculationTopic[]>([]);
  private readonly visibleItems$ = computed(() => this.getVisibleItems(this.data(), this.availableCalculationTopics()));
  chartData$ = computed(() => this.toChartData(this.visibleItems$()));
  legendGroups$ = computed(() => this.toLegendGroups(this.visibleItems$()));

  readonly headings: Record<EmissionProcessStepType, string> = {
    APPLICATION: 'Emissions according to Proof of Origin',
    REGULATORY: 'Emissions according to RED III',
  };

  private readonly outerColors = ['#d2e5eb', '#6aa7b4', '#1f6a79'];
  private readonly innerColors = ['#a8d0bf', '#85b8a6', '#689f8e', '#40665b', '#3c605c'];

  private chart?: ECharts;

  onChartInit(chart: ECharts): void {
    this.chart = chart;
  }

  onLegendEnter(entry: LegendEntry): void {
    this.chart?.dispatchAction({ type: 'highlight', seriesIndex: entry.seriesIndex, dataIndex: entry.dataIndex });
    this.chart?.dispatchAction({ type: 'showTip', seriesIndex: entry.seriesIndex, dataIndex: entry.dataIndex });
  }

  onLegendLeave(entry: LegendEntry): void {
    this.chart?.dispatchAction({ type: 'downplay', seriesIndex: entry.seriesIndex, dataIndex: entry.dataIndex });
    this.chart?.dispatchAction({ type: 'hideTip' });
  }

  private getVisibleItems(
    emissionItems: EmissionForProcessStepDto[],
    availableCalculationTopics: CalculationTopic[],
  ): VisibleEmissionItems {
    const all = emissionItems.filter((item) => {
      if (item.processStepType === 'REGULATORY') {
        return true;
      }

      const topic = this.emissionTopicMap[item.name];

      return topic !== undefined && availableCalculationTopics.includes(topic);
    });

    return {
      all,
      regulatory: all.filter((item) => item.processStepType === 'REGULATORY' && item.amount > 0),
      application: all.filter((item) => item.processStepType === 'APPLICATION' && item.amount > 0),
    };
  }

  private toChartData(items: VisibleEmissionItems): EChartsOption {
    const chartOption: EChartsOption = this.getChartOption();

    if (items.application.length === 0) {
      chartOption.title = { text: 'Keine Daten' };
    } else {
      const outerPie = this.createPieSeries(['37%', '55%'], 'outer', items.regulatory, this.outerColors, items.all);

      const innerPie = this.createPieSeries(['10%', '32%'], 'inner', items.application, this.innerColors, items.all);

      const series: PieSeriesOption[] = [];
      series[REGULATORY_SERIES_INDEX] = outerPie;
      series[APPLICATION_SERIES_INDEX] = innerPie;
      chartOption.series = series;
    }

    return chartOption;
  }

  private toLegendGroups(items: VisibleEmissionItems): LegendGroup[] {
    const toEntries = (list: EmissionForProcessStepDto[], colors: string[], seriesIndex: number): LegendEntry[] =>
      list.map((item, index) => ({
        name: item.name,
        description: item.description,
        color: colors[index],
        seriesIndex,
        dataIndex: index,
      }));

    return [
      {
        type: 'REGULATORY',
        heading: this.headings.REGULATORY,
        entries: toEntries(items.regulatory, this.outerColors, REGULATORY_SERIES_INDEX),
      },
      {
        type: 'APPLICATION',
        heading: this.headings.APPLICATION,
        entries: toEntries(items.application, this.innerColors, APPLICATION_SERIES_INDEX),
      },
    ];
  }

  private getDefaultPieSeries(radius: [string | number, string]): PieSeriesOption {
    return {
      type: 'pie',
      radius: radius,
      avoidLabelOverlap: false,
      itemStyle: {
        borderRadius: 4,
        borderColor: '#fff',
        borderWidth: 1,
      },
      center: ['30%', '50%'],
      label: {
        alignTo: 'labelLine',
        lineHeight: 16,
        rich: {
          amount: {
            fontSize: 14,
            color: '#666',
          },
          name: {
            fontSize: 14,
          },
        },
      },
      data: [{ value: 0, name: '' }],
    };
  }

  private readonly emissionTopicMap: Partial<Record<string, CalculationTopic>> = {
    [EmissionStringConstants.TYPES.EPS]: CalculationTopic.POWER_SUPPLY,
    [EmissionStringConstants.TYPES.EWS]: CalculationTopic.WATER_SUPPLY,
    [EmissionStringConstants.TYPES.EHP]: CalculationTopic.HYDROGEN_PRODUCTION,
    [EmissionStringConstants.TYPES.EHS]: CalculationTopic.HYDROGEN_STORAGE,
    [EmissionStringConstants.TYPES.EHB]: CalculationTopic.HYDROGEN_BOTTLING,
    [EmissionStringConstants.TYPES.EHT]: CalculationTopic.HYDROGEN_TRANSPORTATION,
    [EmissionStringConstants.TYPES.EHC]: CalculationTopic.HYDROGEN_COMPRESSION,
    [EmissionStringConstants.TYPES.EHE]: CalculationTopic.HYDROGEN_END_USE,
  };

  private readonly tooltipFormatter = (
    params: DefaultLabelFormatterCallbackParams,
    dataTotal: EmissionForProcessStepDto[],
  ): string => {
    const percent = this.percentPipe.transform((params.percent ?? 0) / 100, '1.0-1');
    const description = dataTotal.find((item) => item.name === params.name)?.description;
    return `${params.marker} ${params.name} (${description}): ${params.value} ${MeasurementUnit.G_CO2} (${percent})`;
  };

  private readonly getChartOption = (): EChartsOption => ({
    title: { text: '' },
    tooltip: {},
    series: [],
  });

  private createPieSeries(
    radius: [string, string],
    position: 'inner' | 'outer',
    data: EmissionForProcessStepDto[],
    colors: string[],
    totalItems: EmissionForProcessStepDto[],
  ): PieSeriesOption {
    const pieSeries = this.getDefaultPieSeries(radius);
    pieSeries.name = position === 'inner' ? 'APPLICATION' : 'REGULATORY';
    pieSeries.label = {
      position: position,
      formatter: (params) => this.percentPipe.transform((params.percent ?? 0) / 100, '1.0-1') ?? '',
    };
    pieSeries.emphasis = {
      scale: true,
      scaleSize: 6,
      label: {
        show: true,
        fontSize: 16,
        fontWeight: 'bold',
        formatter: (params) => this.percentPipe.transform((params.percent ?? 0) / 100, '1.2-2') ?? '',
      },
    };
    pieSeries.data = data.map((item, index) => ({
      value: +item.amount.toFixed(2),
      name: item.name,
      itemStyle: { color: colors[index] },
    }));
    pieSeries.tooltip = { formatter: (params) => this.tooltipFormatter(params, totalItems) };
    return pieSeries;
  }
}
