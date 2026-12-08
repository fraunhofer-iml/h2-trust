/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CommonModule } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { debounce, form, FormField } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { BatchDto } from '@h2-trust/contracts/dtos';
import { MeasurementUnit, ProcessType } from '@h2-trust/domain';
import { BatchTypeChipComponent } from '../../../layout/chips/batch-type-chip.component';
import { RfnboChipComponent } from '../../../layout/chips/rfnbo-chip.component';
import { BatchFilterModel } from '../../../shared/model/batch-filter.model';
import { PaginationModel } from '../../../shared/model/pagination.model';
import { EnumPipe } from '../../../shared/pipes/enum.pipe';
import { UnitPipe } from '../../../shared/pipes/unit.pipe';
import { QueryKeyPrefix } from '../../../shared/queries/shared-query-keys';
import { BatchService } from '../../../shared/services/batch/batch.service';
import { BatchActivityComponent } from './batch-page-activity/batch-activity.component';

@Component({
  selector: 'app-batch-page',
  imports: [
    CommonModule,
    MatTableModule,
    MatFormFieldModule,
    MatSelectModule,
    ReactiveFormsModule,
    FormsModule,
    MatInputModule,
    FormField,
    MatPaginatorModule,
    RfnboChipComponent,
    UnitPipe,
    EnumPipe,
    MatButtonModule,
    BatchTypeChipComponent,
    RouterLink,
    MatTooltipModule,
    BatchActivityComponent,
  ],
  templateUrl: './batch-page.component.html',
})
export class BatchPageComponent {
  private readonly paginationStorageKey = 'h2-trust.pagination.process-steps';
  protected readonly MeasurementUnit = MeasurementUnit;
  protected readonly excludedProcessTypes: ProcessType[] = [
    ProcessType.WATER_CONSUMPTION,
    ProcessType.POWER_PRODUCTION,
    ProcessType.HYDROGEN_PRODUCTION,
  ];

  protected readonly availableBatchTypes = Object.values(ProcessType).filter(
    (type) => !this.excludedProcessTypes.includes(type),
  );

  batchService = inject(BatchService);

  displayedColumns = ['id', 'amount', 'createdAt', 'batchType', 'rfnboType', 'dpp'] as const;

  dataSource: MatTableDataSource<BatchDto> = new MatTableDataSource<BatchDto>();
  totalItems = 0;

  filterModel = signal<BatchFilterModel>({
    id: '',
    batchType: null,
  });

  paginationModel = signal<PaginationModel>(this.getStoredPagination());

  protected readonly persistPaginationEffect = effect(() => {
    localStorage.setItem(this.paginationStorageKey, JSON.stringify(this.paginationModel()));
  });

  filterForm = form(this.filterModel, (schemaPath) => {
    debounce(schemaPath.id, 500);
  });

  batchQuery = injectQuery(() => ({
    queryKey: [QueryKeyPrefix.BATCHES, this.filterModel(), this.paginationModel()],
    queryFn: () => this.batchService.getBatches(this.filterModel(), this.paginationModel()),
  }));

  protected readonly tableEffect = effect(() => {
    const paginatedData = this.batchQuery.data();

    if (!paginatedData) return;

    this.dataSource.data = paginatedData.data;
    this.totalItems = paginatedData.totalItems;
  });

  private getStoredPagination(): PaginationModel {
    const storedPagination = localStorage.getItem(this.paginationStorageKey);

    if (!storedPagination) {
      return {
        pageIndex: 0,
        pageSize: 5,
      };
    }

    try {
      const parsedPagination = JSON.parse(storedPagination) as Partial<PaginationModel>;

      return {
        pageIndex: parsedPagination.pageIndex ?? 0,
        pageSize: parsedPagination.pageSize ?? 5,
      };
    } catch {
      return {
        pageIndex: 0,
        pageSize: 5,
      };
    }
  }

  onPageChange(e: PageEvent) {
    this.paginationModel.set({ pageIndex: e.pageIndex, pageSize: e.pageSize });
  }
}
