/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { hashBuffer } from '@h2-trust/blockchain';
import {
  AccountingPeriodMatchingResultDto,
  CsvDocumentIntegrityResultDto,
  PaginatedDataDto,
  ProcessedCsvDto,
  ProductionCSVUploadDto,
  ProductionOverviewDto,
  ProductionStatisticsDto,
  StagedProductionDto,
  StagingSubmissionDto,
  UserDetailsDto,
} from '@h2-trust/contracts/dtos';
import {
  CsvDocumentEntity,
  PaginatedProcessStepEntity,
  ProcessStepEntity,
  ProductionStagingResultEntity,
  ProductionStatisticsEntity,
  StagedProductionEntity,
  UnitFileImport,
  VerifyCsvDocumentIntegrityResultEntity,
} from '@h2-trust/contracts/entities';
import {
  CreateHydrogenProductionStatisticsPayload,
  FinalizeProductionsPayload,
  ProductionDataFilter,
  ReadByIdPayload,
  ReadPaginatedProcessStepsByPredecessorTypesAndOwnerPayload,
  ReadStagedProductionsPayload,
  StageProductionsPayload,
} from '@h2-trust/contracts/payloads';
import { CsvContentType, ProcessType, StagingScope } from '@h2-trust/domain';
import { ProcessStepMessagePatterns, ProductionMessagePatterns, QUEUE_PROCESS_SVC } from '@h2-trust/messaging';
import { CentralizedStorageService } from '@h2-trust/storage';
import { UserService } from '../user/user.service';

@Injectable()
export class ProductionService {
  constructor(
    @Inject(QUEUE_PROCESS_SVC) private readonly processSvc: ClientProxy,
    private readonly storageService: CentralizedStorageService,
    private readonly userService: UserService,
  ) {}

  async readHydrogenProductionsByOwner(
    userId: string,
    pageNumber: number,
    pageSize: number,
    unitName?: string,
    month?: Date,
  ): Promise<PaginatedDataDto<ProductionOverviewDto>> {
    const userDetails: UserDetailsDto = await this.userService.readUserWithCompany(userId);
    const ownerId = userDetails.company.id;
    const payload = new ReadPaginatedProcessStepsByPredecessorTypesAndOwnerPayload(
      [ProcessType.POWER_PRODUCTION],
      ownerId,
      new ProductionDataFilter(pageNumber, pageSize, unitName, month),
    );
    const paginatedProcessStep: PaginatedProcessStepEntity = await firstValueFrom(
      this.processSvc.send(ProcessStepMessagePatterns.READ_PRODUCTION_PAGINATION, payload),
    );
    return PaginatedDataDto.fromEntity<ProductionOverviewDto>(
      paginatedProcessStep.processSteps.map(ProductionOverviewDto.fromEntity),
      paginatedProcessStep.totalAmountOfItems,
      paginatedProcessStep.currentPage,
    );
  }

  async readStagedProductionsByCompanyAndType(
    userId: string,
    stagingScope?: StagingScope,
    type?: CsvContentType,
    from?: Date,
    to?: Date,
  ): Promise<StagedProductionDto[]> {
    const userDetails: UserDetailsDto = await this.userService.readUserWithCompany(userId);
    const ownerId = userDetails.company.id;
    const payload = new ReadStagedProductionsPayload(ownerId, stagingScope, type, from, to);

    const stagedProductions: StagedProductionEntity[] = await firstValueFrom(
      this.processSvc.send(ProductionMessagePatterns.READ_STAGED_PRODUCTION_BY_COMPANY, payload),
    );
    return stagedProductions.map(StagedProductionDto.fromEntity);
  }

  async assembleHydrogenProductionStatistics(
    userId: string,
    unitName: string,
    month: Date,
  ): Promise<ProductionStatisticsDto> {
    const userDetails: UserDetailsDto = await this.userService.readUserWithCompany(userId);
    const ownerId = userDetails.company.id;

    const payload = new CreateHydrogenProductionStatisticsPayload(ownerId, month, unitName);
    const productionStatistics: ProductionStatisticsEntity = await firstValueFrom(
      this.processSvc.send(ProductionMessagePatterns.ASSEMBLE_PRODUCTION_STATISTICS, payload),
    );
    return ProductionStatisticsDto.fromEntity(productionStatistics);
  }

  async importCsvFiles(
    stageProductionFiles: Express.Multer.File | Express.Multer.File[],
    dto: ProductionCSVUploadDto,
    userId: string,
  ) {
    const stageProductions: UnitFileImport[] = this.mapUnitsToFiles(
      dto.unitIds,
      stageProductionFiles,
      dto.csvContentType,
      dto.csvContentTypes,
    );

    const userDetails: UserDetailsDto = await this.userService.readUserWithCompany(userId);

    const payload = new StageProductionsPayload(stageProductions, userId, userDetails.company.id, dto.timeZone);
    const matchingResult = await firstValueFrom(
      this.processSvc.send<ProductionStagingResultEntity>(ProductionMessagePatterns.STAGE, payload),
    );
    return AccountingPeriodMatchingResultDto.fromEntity(matchingResult);
  }

  private mapUnitsToFiles(
    unitIds: string | string[],
    files: Express.Multer.File | Express.Multer.File[],
    type: CsvContentType,
    typesPerFile?: CsvContentType | CsvContentType[],
  ): UnitFileImport[] {
    const normalizedFiles = Array.isArray(files) ? files : [files];
    const normalizedUnitIds: string[] = Array.isArray(unitIds) ? unitIds : [unitIds];
    const normalizedTypes: CsvContentType[] =
      typesPerFile === undefined
        ? normalizedFiles.map(() => type)
        : Array.isArray(typesPerFile)
          ? typesPerFile
          : [typesPerFile];

    if (normalizedTypes.some((t) => t != CsvContentType.HYDROGEN && t != CsvContentType.POWER)) {
      throw new BadRequestException(`Stage production contains invalid types.`);
    }

    if (normalizedTypes.length !== normalizedFiles.length) {
      throw new BadRequestException(
        `Content type count must match file count: expected ${normalizedFiles.length}, got ${normalizedTypes.length}.`,
      );
    }

    if (!normalizedFiles || normalizedFiles.length === 0) {
      throw new BadRequestException(`Missing file for ${type} production.`);
    }

    if (normalizedUnitIds.length !== normalizedFiles.length) {
      throw new BadRequestException(
        `Unit IDs count must match file count for ${type} production: expected ${normalizedFiles.length}, got ${normalizedUnitIds.length}.`,
      );
    }

    return normalizedFiles.map((file, i) => {
      const unitId = normalizedUnitIds[i];
      const hashedFileBuffer = hashBuffer(file.buffer);
      const encodedFileBuffer = file.buffer.toString('base64');
      return new UnitFileImport(unitId, hashedFileBuffer, encodedFileBuffer, normalizedTypes[i]);
    });
  }

  async createProductionsFromStaging(dto: StagingSubmissionDto, userId: string): Promise<ProductionOverviewDto[]> {
    const payload: FinalizeProductionsPayload = new FinalizeProductionsPayload(
      userId,
      dto.stagedHydrogenProduction,
      dto.stagedPowerProductions,
    );
    const processSteps: ProcessStepEntity[] = await firstValueFrom(
      this.processSvc.send<ProcessStepEntity[]>(ProductionMessagePatterns.FINALIZE, payload),
    );
    return processSteps.map(ProductionOverviewDto.fromEntity);
  }

  async readCsvDocumentsByCompany(userId: string): Promise<ProcessedCsvDto[]> {
    const userDetails: UserDetailsDto = await this.userService.readUserWithCompany(userId);

    const csvDocuments: CsvDocumentEntity[] = await firstValueFrom(
      this.processSvc.send(
        ProductionMessagePatterns.READ_CSV_DOCUMENTS_BY_COMPANY,
        new ReadByIdPayload(userDetails.company.id),
      ),
    );

    return csvDocuments.map((doc) => ProcessedCsvDto.fromEntity(doc, this.storageService.endpointUrl));
  }

  async verifyCsvDocumentIntegrity(id: string): Promise<CsvDocumentIntegrityResultDto> {
    const verificationResult: VerifyCsvDocumentIntegrityResultEntity = await firstValueFrom(
      this.processSvc.send(ProductionMessagePatterns.VERIFY_CSV_DOCUMENT_INTEGRITY, new ReadByIdPayload(id)),
    );

    return CsvDocumentIntegrityResultDto.fromEntity(verificationResult);
  }
}
