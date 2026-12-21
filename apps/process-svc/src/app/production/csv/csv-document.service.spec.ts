/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Readable } from 'stream';
import { Test, TestingModule } from '@nestjs/testing';
import { BlockchainService, verifyStreamWithStoredHash } from '@h2-trust/blockchain';
import { FeatureFlagService } from '@h2-trust/configuration';
import { CsvDocumentEntity, ProofEntity } from '@h2-trust/contracts/entities';
import { CsvDocumentEntityFixture, ProofEntityFixture } from '@h2-trust/contracts/entities/fixtures';
import { ReadByIdPayload } from '@h2-trust/contracts/payloads';
import { CsvImportRepository } from '@h2-trust/database';
import { CsvContentType, CsvDocumentIntegrityStatus } from '@h2-trust/domain';
import { CentralizedStorageService, DecentralizedStorageService } from '@h2-trust/storage';
import { CsvDocumentService } from './csv-document.service';

jest.mock('@h2-trust/blockchain', () => ({
  ...jest.requireActual('@h2-trust/blockchain'),
  verifyStreamWithStoredHash: jest.fn(),
}));

describe('CsvDocumentService', () => {
  let service: CsvDocumentService;
  const verifyStreamWithStoredHashMock = jest.mocked(verifyStreamWithStoredHash);

  const csvImportRepositoryMock = {
    findAllCsvDocumentsByCompanyId: jest.fn(),
    findCsvDocumentById: jest.fn(),
    updateVerificationResult: jest.fn(),
  };

  const storageServiceMock = {
    downloadFile: jest.fn(),
  };

  const blockchainServiceMock = {
    endpointUrl: 'https://blockchain.io/rpc',
    smartContractAddress: '0xFbf708eE4a5887E96Faea1DDFA6cF6C828695223',
    explorerUrl: 'https://blockchain.io/tx',
    retrieveProof: jest.fn(),
    retrieveBlockchainMetadata: jest.fn(),
  };

  const featureFlagServiceMock = {
    verificationEnabled: true,
  };

  beforeEach(async () => {
    featureFlagServiceMock.verificationEnabled = true;
    csvImportRepositoryMock.updateVerificationResult.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CsvDocumentService,
        {
          provide: CsvImportRepository,
          useValue: csvImportRepositoryMock,
        },
        {
          provide: CentralizedStorageService,
          useValue: storageServiceMock,
        },
        {
          provide: DecentralizedStorageService,
          useValue: storageServiceMock,
        },
        {
          provide: BlockchainService,
          useValue: blockchainServiceMock,
        },
        {
          provide: FeatureFlagService,
          useValue: featureFlagServiceMock,
        },
      ],
    }).compile();

    service = module.get<CsvDocumentService>(CsvDocumentService);
  });

  afterEach(() => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  describe('findByCompany', () => {
    it('should return all CSV documents when a company is provided', async () => {
      // arrange
      const givenCompanyId = 'company-1';
      const givenPayload = new ReadByIdPayload(givenCompanyId);
      const givenDocuments = [
        CsvDocumentEntityFixture.create({
          id: 'doc-1',
          fileName: 'file-1.csv',
          type: CsvContentType.POWER,
          startedAt: new Date(),
          endedAt: new Date(),
          amount: 10,
        }),
        CsvDocumentEntityFixture.create({
          id: 'doc-2',
          fileName: 'file-2.csv',
          type: CsvContentType.HYDROGEN,
          startedAt: new Date(),
          endedAt: new Date(),
          amount: 5,
        }),
      ];

      csvImportRepositoryMock.findAllCsvDocumentsByCompanyId.mockResolvedValue(givenDocuments);

      // act
      const actualResult = await service.findByCompany(givenPayload);

      // assert
      expect(csvImportRepositoryMock.findAllCsvDocumentsByCompanyId).toHaveBeenCalledWith(givenCompanyId);
      expect(actualResult).toEqual(givenDocuments);
    });
  });

  describe('verifyCsvDocumentIntegrity', () => {
    it(`should return ${CsvDocumentIntegrityStatus.VERIFIED} when file exists and hash verification succeeds`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('doc-1');
      const givenDocument = CsvDocumentEntityFixture.create({
        id: givenPayload.id,
        fileName: 'production.csv',
        type: CsvContentType.POWER,
        amount: 42,
        transactionHash: 'tx-hash',
      });

      const givenFileStream = Readable.from(['csv-content']);
      const givenProof = ProofEntityFixture.create({
        uuid: givenDocument.id,
        hash: 'stored-hash',
        cid: 'cid-1',
      });

      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(givenDocument);
      storageServiceMock.downloadFile.mockResolvedValue(givenFileStream);
      blockchainServiceMock.retrieveProof.mockResolvedValue(givenProof);
      blockchainServiceMock.retrieveBlockchainMetadata.mockResolvedValue({
        blockNumber: 123,
        blockTimestamp: new Date('2026-01-01T00:15:00.000Z'),
      });
      verifyStreamWithStoredHashMock.mockResolvedValue(true);

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(csvImportRepositoryMock.updateVerificationResult).toHaveBeenCalledWith(
        givenDocument.id,
        CsvDocumentIntegrityStatus.VERIFIED,
        actualResult.message,
        givenDocument.transactionHash,
      );
      expect(csvImportRepositoryMock.findCsvDocumentById).toHaveBeenCalledWith(givenPayload.id);
      expect(storageServiceMock.downloadFile).toHaveBeenCalledWith(givenDocument.fileName);
      expect(blockchainServiceMock.retrieveProof).toHaveBeenCalledWith(givenDocument.id);
      expect(blockchainServiceMock.retrieveBlockchainMetadata).toHaveBeenCalledWith(givenDocument.transactionHash);
      expect(verifyStreamWithStoredHashMock).toHaveBeenCalledWith(givenFileStream, givenProof.hash);
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.VERIFIED);
      expect(actualResult.documentId).toBe(givenDocument.id);
      expect(actualResult.fileName).toBe(givenDocument.fileName);
      expect(actualResult.transactionHash).toBe(givenDocument.transactionHash);
      expect(actualResult.blockNumber).toBe(123);
      expect(actualResult.blockTimestamp).toEqual(new Date('2026-01-01T00:15:00.000Z'));
      expect(actualResult.blockchainNetwork).toBe(blockchainServiceMock.endpointUrl);
      expect(actualResult.smartContractAddress).toBe(blockchainServiceMock.smartContractAddress);
      expect(actualResult.blockchainExplorerUrl).toBe(
        `${blockchainServiceMock.explorerUrl}/${givenDocument.transactionHash}`,
      );
      expect(actualResult.message).toContain('The file matches the registered proof.');
    });

    it(`should return ${CsvDocumentIntegrityStatus.MISMATCH} when hash verification fails`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('doc-2');
      const givenDocument = CsvDocumentEntityFixture.create({
        id: givenPayload.id,
        fileName: 'hydrogen.csv',
        type: CsvContentType.HYDROGEN,
        amount: 7,
        transactionHash: 'tx-hash-2',
      });

      const givenFileStream = Readable.from(['csv-content']);
      const givenProof = ProofEntityFixture.create({
        uuid: givenDocument.id,
        hash: 'stored-hash-2',
        cid: 'cid-2',
      });

      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(givenDocument);
      storageServiceMock.downloadFile.mockResolvedValue(givenFileStream);
      blockchainServiceMock.retrieveProof.mockResolvedValue(givenProof);
      blockchainServiceMock.retrieveBlockchainMetadata.mockResolvedValue({
        blockNumber: 456,
        blockTimestamp: new Date('2026-01-01T00:15:00.000Z'),
      });
      verifyStreamWithStoredHashMock.mockResolvedValue(false);

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.MISMATCH);
      expect(actualResult.documentId).toBe(givenDocument.id);
      expect(actualResult.fileName).toBe(givenDocument.fileName);
      expect(actualResult.transactionHash).toBe(givenDocument.transactionHash);
      expect(actualResult.blockNumber).toBe(456);
      expect(actualResult.blockTimestamp).toEqual(new Date('2026-01-01T00:15:00.000Z'));
      expect(actualResult.blockchainNetwork).toBe(blockchainServiceMock.endpointUrl);
      expect(actualResult.smartContractAddress).toBe(blockchainServiceMock.smartContractAddress);
      expect(actualResult.blockchainExplorerUrl).toBe(
        `${blockchainServiceMock.explorerUrl}/${givenDocument.transactionHash}`,
      );
      expect(actualResult.message).toContain('The file does not match the registered proof.');
      expect(blockchainServiceMock.retrieveBlockchainMetadata).toHaveBeenCalledWith(givenDocument.transactionHash);
    });

    it(`should return ${CsvDocumentIntegrityStatus.FAILED} when blockchain integration is disabled`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('doc-1');
      const givenDocument = CsvDocumentEntityFixture.create({
        id: givenPayload.id,
        fileName: 'production.csv',
        type: CsvContentType.POWER,
        amount: 42,
        transactionHash: 'tx-hash',
      });

      featureFlagServiceMock.verificationEnabled = false;
      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(givenDocument);
      const hashVerifySpy = verifyStreamWithStoredHashMock;

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.FAILED);
      expect(actualResult.documentId).toBe(givenDocument.id);
      expect(actualResult.fileName).toBe(givenDocument.fileName);
      expect(actualResult.transactionHash).toBe(givenDocument.transactionHash);
      expect(actualResult.message).toContain('Blockchain integration disabled, cannot verify file integrity.');
      expect(actualResult.blockNumber).toBeNull();
      expect(actualResult.blockTimestamp).toBeNull();
      expect(actualResult.blockchainNetwork).toBeNull();
      expect(actualResult.smartContractAddress).toBeNull();
      expect(actualResult.blockchainExplorerUrl).toBeNull();
      expect(storageServiceMock.downloadFile).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveProof).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveBlockchainMetadata).not.toHaveBeenCalled();
      expect(hashVerifySpy).not.toHaveBeenCalled();
    });

    it(`should return ${CsvDocumentIntegrityStatus.FAILED} when document does not exist`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('missing-document-id');
      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(null);
      const hashVerifySpy = verifyStreamWithStoredHashMock;

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.FAILED);
      expect(actualResult.documentId).toBe(givenPayload.id);
      expect(actualResult.fileName).toBeNull();
      expect(actualResult.transactionHash).toBeNull();
      expect(actualResult.message).toContain(`Document with id ${givenPayload.id} does not exist`);
      expect(actualResult.blockNumber).toBeNull();
      expect(actualResult.blockTimestamp).toBeNull();
      expect(actualResult.blockchainNetwork).toBe(blockchainServiceMock.endpointUrl);
      expect(actualResult.smartContractAddress).toBe(blockchainServiceMock.smartContractAddress);
      expect(actualResult.blockchainExplorerUrl).toBeNull();

      expect(csvImportRepositoryMock.updateVerificationResult).not.toHaveBeenCalled();
      expect(csvImportRepositoryMock.findCsvDocumentById).toHaveBeenCalledWith(givenPayload.id);
      expect(storageServiceMock.downloadFile).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveProof).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveBlockchainMetadata).not.toHaveBeenCalled();
      expect(hashVerifySpy).not.toHaveBeenCalled();
    });

    it(`should return ${CsvDocumentIntegrityStatus.FAILED} when document has no transaction hash`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('doc-without-hash');
      const givenDocument = new CsvDocumentEntity(
        givenPayload.id,
        'production.csv',
        CsvContentType.POWER,
        new Date(),
        new Date(),
        1,
      );

      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(givenDocument);
      const hashVerifySpy = verifyStreamWithStoredHashMock;

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.FAILED);
      expect(actualResult.documentId).toBe(givenDocument.id);
      expect(actualResult.fileName).toBe(givenDocument.fileName);
      expect(actualResult.transactionHash).toBeUndefined();
      expect(actualResult.message).toContain(`Document with id ${givenPayload.id} has no transaction hash`);
      expect(actualResult.blockNumber).toBeNull();
      expect(actualResult.blockTimestamp).toBeNull();
      expect(actualResult.blockchainNetwork).toBe(blockchainServiceMock.endpointUrl);
      expect(actualResult.smartContractAddress).toBe(blockchainServiceMock.smartContractAddress);
      expect(actualResult.blockchainExplorerUrl).toBeNull();

      expect(csvImportRepositoryMock.findCsvDocumentById).toHaveBeenCalledWith(givenPayload.id);
      expect(storageServiceMock.downloadFile).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveProof).not.toHaveBeenCalled();
      expect(blockchainServiceMock.retrieveBlockchainMetadata).not.toHaveBeenCalled();
      expect(hashVerifySpy).not.toHaveBeenCalled();
    });

    it(`should return ${CsvDocumentIntegrityStatus.FAILED} when file does not exist in storage`, async () => {
      // arrange
      const givenPayload = new ReadByIdPayload('doc-3');
      const givenDocument = CsvDocumentEntityFixture.create({
        id: givenPayload.id,
        fileName: 'missing-file.csv',
        type: CsvContentType.POWER,
        amount: 3,
        transactionHash: 'tx-hash-3',
      });

      csvImportRepositoryMock.findCsvDocumentById.mockResolvedValue(givenDocument);
      storageServiceMock.downloadFile.mockResolvedValue(null);
      blockchainServiceMock.retrieveProof.mockResolvedValue(new ProofEntity(givenDocument.id, 'hash-3', 'cid-3'));
      blockchainServiceMock.retrieveBlockchainMetadata.mockResolvedValue({
        blockNumber: 789,
        blockTimestamp: new Date('2026-01-01T00:15:00.000Z'),
      });
      const hashVerifySpy = verifyStreamWithStoredHashMock;

      // act
      const actualResult = await service.verifyCsvDocumentIntegrity(givenPayload);

      // assert
      expect(actualResult.status).toBe(CsvDocumentIntegrityStatus.FAILED);
      expect(actualResult.documentId).toBe(givenDocument.id);
      expect(actualResult.fileName).toBe(givenDocument.fileName);
      expect(actualResult.transactionHash).toBe(givenDocument.transactionHash);
      expect(actualResult.message).toContain(
        `Csv file with name ${givenDocument.fileName} does not exist in storage, cannot verify file.`,
      );
      expect(actualResult.blockNumber).toBeNull();
      expect(actualResult.blockTimestamp).toBeNull();
      expect(actualResult.blockchainNetwork).toBe(blockchainServiceMock.endpointUrl);
      expect(actualResult.smartContractAddress).toBe(blockchainServiceMock.smartContractAddress);
      expect(actualResult.blockchainExplorerUrl).toBe(
        `${blockchainServiceMock.explorerUrl}/${givenDocument.transactionHash}`,
      );

      expect(csvImportRepositoryMock.findCsvDocumentById).toHaveBeenCalledWith(givenPayload.id);
      expect(storageServiceMock.downloadFile).toHaveBeenCalledWith(givenDocument.fileName);
      expect(blockchainServiceMock.retrieveProof).toHaveBeenCalledWith(givenDocument.id);
      expect(blockchainServiceMock.retrieveBlockchainMetadata).toHaveBeenCalledWith(givenDocument.transactionHash);
      expect(hashVerifySpy).not.toHaveBeenCalled();
    });
  });
});
