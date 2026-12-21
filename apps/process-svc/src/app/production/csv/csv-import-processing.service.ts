/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Injectable, Optional } from '@nestjs/common';
import { hashBuffer } from '@h2-trust/blockchain';
import { UnitAccountingPeriods, UnitFileImport } from '@h2-trust/contracts/entities';
import { CreateCsvDocumentInput } from '@h2-trust/database';
import { BatchType } from '@h2-trust/domain';
import { InternalException, ValidationException } from '@h2-trust/exceptions';
import { CentralizedStorageService, ContentType, DecentralizedStorageService } from '@h2-trust/storage';
import { assertValidTimeZone } from '@h2-trust/utils';
import { ParsedImport } from '../production.types';
import { parseAccountingPeriodCsvBuffer } from './accounting-period-csv-parser';

@Injectable()
export class CsvImportProcessingService {
  private static readonly validHeaders: Record<
    Exclude<BatchType, BatchType.WATER | BatchType.H2_PRODUCTION>,
    string[]
  > = {
    POWER: ['time', 'amount'],
    HYDROGEN: ['time', 'amount', 'power'],
  };

  constructor(
    private readonly centralizedStorageService: CentralizedStorageService,
    @Optional() private readonly decentralizedStorageService: DecentralizedStorageService | null,
  ) {}

  async parseAndUploadFiles(unitFileImports: UnitFileImport[], timeZone: string): Promise<ParsedImport[]> {
    assertValidTimeZone(timeZone);
    this.assertNoDuplicateFiles(unitFileImports);
    return Promise.all(
      unitFileImports.map(async (ufi) => {
        const headers = CsvImportProcessingService.validHeaders[ufi.productionType];
        const buffer = Buffer.from(ufi.encodedFileBuffer, 'base64');
        const computedHash = hashBuffer(buffer);
        const expectedHash = ufi.hashedFileBuffer;

        if (computedHash !== expectedHash) {
          throw new ValidationException(
            `File integrity check failed for unit ${ufi.unitId}: expected hash ${expectedHash} but computed ${computedHash}`,
          );
        }

        const accountingPeriods = await parseAccountingPeriodCsvBuffer(buffer, headers, timeZone).catch(
          (error: unknown) => {
            if (error instanceof ValidationException) {
              throw new ValidationException(
                `${ufi.productionType} production file: ${error.message}`,
                error.validationErrors,
                error,
              );
            }
            throw error;
          },
        );

        if (!accountingPeriods.length) {
          throw new ValidationException(`${ufi.productionType} production file does not contain any valid items.`);
        }

        const fileName = `${expectedHash}.csv`;
        await this.centralizedStorageService.uploadFile(fileName, buffer, ContentType.CSV);

        const cid = this.decentralizedStorageService
          ? await this.decentralizedStorageService.uploadFile(fileName, buffer, ContentType.CSV)
          : null;

        return {
          periods: new UnitAccountingPeriods(ufi.unitId, accountingPeriods),
          type: ufi.productionType,
          fileName,
          hash: expectedHash,
          cid,
        };
      }),
    );
  }

  private assertNoDuplicateFiles(unitFileImports: UnitFileImport[]): void {
    const seenHashes = new Set<string>();
    for (const ufi of unitFileImports) {
      if (seenHashes.has(ufi.hashedFileBuffer)) {
        throw new ValidationException('The same file was selected more than once. Please upload each file only once.');
      }
      seenHashes.add(ufi.hashedFileBuffer);
    }
  }

  createCsvDocumentInputs(parsedImports: ParsedImport[]): CreateCsvDocumentInput[] {
    if (parsedImports.length === 0) {
      throw new InternalException('createCsvDocumentInputs called with empty parsedImports');
    }
    return parsedImports.map((production) => {
      const { startedAt, endedAt, amount } = production.periods.accountingPeriods.reduce(
        (acc, accountingPeriod) => {
          const time = accountingPeriod.time.getTime();
          const amount = accountingPeriod.amount;

          return {
            startedAt: Math.min(acc.startedAt, time),
            endedAt: Math.max(acc.endedAt, time),
            amount: acc.amount + amount,
          };
        },
        { startedAt: Infinity, endedAt: -Infinity, amount: 0 },
      );

      return {
        type: production.type,
        startedAt: new Date(startedAt),
        endedAt: new Date(endedAt),
        fileName: production.fileName,
        amount,
        unitId: production.periods.unitId,
      };
    });
  }
}
