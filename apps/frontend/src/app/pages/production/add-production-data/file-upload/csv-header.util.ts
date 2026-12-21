/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CsvContentType } from '@h2-trust/domain';

export const REQUIRED_CSV_COLUMNS: Record<CsvContentType, readonly string[]> = {
  [CsvContentType.POWER]: ['time', 'amount'],
  [CsvContentType.HYDROGEN]: ['time', 'amount', 'power'],
};

export interface CsvHeaderCheck {
  columns: string[];
  missing: string[];
  likelyType?: CsvContentType;
}

export function readCsvHeaderColumns(text: string): string[] {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const unquote = (value: string) => value.replace(/^"(.*)"$/, '$1');
  return firstLine
    .split(',')
    .map((column) => unquote(column.trim()).trim())
    .filter((column) => column.length > 0);
}

export function checkCsvHeader(text: string, selectedType: CsvContentType): CsvHeaderCheck {
  const columns = readCsvHeaderColumns(text);
  const missing = REQUIRED_CSV_COLUMNS[selectedType].filter((column) => !columns.includes(column));
  const hasColumns = (type: CsvContentType) => REQUIRED_CSV_COLUMNS[type].every((column) => columns.includes(column));

  let likelyType: CsvContentType | undefined;
  if (selectedType === CsvContentType.HYDROGEN && missing.length > 0 && hasColumns(CsvContentType.POWER)) {
    likelyType = CsvContentType.POWER;
  } else if (selectedType === CsvContentType.POWER && hasColumns(CsvContentType.HYDROGEN)) {
    likelyType = CsvContentType.HYDROGEN;
  }

  return { columns, missing, likelyType };
}
