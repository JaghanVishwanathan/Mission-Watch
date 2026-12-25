// Tree-shaken ECharts build: only what the analytics and intelligence pages draw. Loaded lazily via
// provideEchartsCore, so it never ships in the initial bundle (NFR-01).
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([
  BarChart,
  LineChart,
  ScatterChart,
  AriaComponent,
  GridComponent,
  TooltipComponent,
  SVGRenderer,
]);

export { echarts };
