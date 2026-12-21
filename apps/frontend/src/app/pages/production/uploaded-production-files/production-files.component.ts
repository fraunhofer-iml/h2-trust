/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { SelectionModel } from '@angular/cdk/collections';
import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, computed, DestroyRef, effect, inject, signal, ViewChild } from '@angular/core';
import { debounce, form, FormField } from '@angular/forms/signals';
import { MatBottomSheetModule } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule, MatLabel } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltip } from '@angular/material/tooltip';
import { RouterModule } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { ProcessedCsvDto } from '@h2-trust/contracts/dtos';
import { BatchType, CsvContentType, MeasurementUnit } from '@h2-trust/domain';
import { CsvContentTypeChipComponent } from '../../../layout/chips/csv-content-type-chip.component';
import { VerificationStatusChipComponent } from '../../../layout/chips/verification-status-chip.component';
import { H2TrustRouterLinks } from '../../../shared/constants/router-links';
import { H2TrustRoutes } from '../../../shared/constants/routes';
import { UnitPipe } from '../../../shared/pipes/unit.pipe';
import { QueryKeyPrefix } from '../../../shared/queries/shared-query-keys';
import { ProductionService } from '../../../shared/services/production/production.service';
import { UserRolesStore } from '../../../shared/store/user-role.store';
import { VerificationResultStore } from '../../../shared/store/verification-result.store';
import { DownloadButtonComponent } from './download-button/download-button.component';
import { VerifyComponent } from './verification/verify.component';

interface FilterModel {
  input: string;
  fileType: CsvContentType | null;
  start: Date | null;
  end: Date | null;
}

@Component({
  selector: 'app-production-files',
  imports: [
    CommonModule,
    MatTableModule,
    MatPaginatorModule,
    MatChipsModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatLabel,
    MatSelectModule,
    UnitPipe,
    MatSortModule,
    MatCheckboxModule,
    DownloadButtonComponent,
    FormField,
    MatTooltip,
    MatBottomSheetModule,
    VerifyComponent,
    CsvContentTypeChipComponent,
    VerificationStatusChipComponent,
    RouterModule,
  ],
  providers: [ProductionService, provideNativeDateAdapter()],
  templateUrl: './production-files.component.html',
})
export class ProductionFilesComponent implements AfterViewInit {
  protected readonly H2TrustRouterLinks = H2TrustRouterLinks;
  protected readonly H2TrustRoutes = H2TrustRoutes;
  protected readonly MeasurementUnit = MeasurementUnit;
  protected readonly CsvContentType = BatchType;
  private readonly paginationStorageKey = 'h2-trust.pagination.uploads';
  private readonly destroyRef = inject(DestroyRef);
  private readonly viewReady = signal(false);
  private paginationRestored = false;
  protected readonly paginationModel = signal(this.getStoredPagination());

  private displayedColumns = [
    'select',
    'name',
    'uploadedBy',
    'startedAt',
    'endedAt',
    'type',
    'amount',
    'verificationStatus',
    'button',
  ] as const;

  displayedColumns$ = computed(() => {
    if (this.roles.isHydrogenProducer() && this.roles.isPowerProducer()) {
      return this.displayedColumns;
    }
    return this.displayedColumns.filter((col) => col !== 'type');
  });

  readonly displayedCsvContentTypes: { name: string; value: CsvContentType | null }[] = [
    { name: 'Hydrogen', value: CsvContentType.HYDROGEN },
    { name: 'Power', value: CsvContentType.POWER },
    { name: 'All', value: null },
  ] as const;

  productionService = inject(ProductionService);
  resultStore = inject(VerificationResultStore);
  roles = inject(UserRolesStore);

  searchModel = signal<FilterModel>({
    input: '',
    fileType: null,
    start: null,
    end: null,
  });

  searchForm = form(this.searchModel, (schemaPath) => {
    debounce(schemaPath.input, 500);
  });

  dataSource: MatTableDataSource<ProcessedCsvDto> = new MatTableDataSource<ProcessedCsvDto>();
  selection = new SelectionModel<ProcessedCsvDto>(true, []);

  @ViewChild(MatPaginator) paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;

  uploadsQuery = injectQuery(() => ({
    queryKey: [QueryKeyPrefix.UPLOADED_FILES],
    queryFn: (): Promise<ProcessedCsvDto[]> => this.productionService.getUploadedCsvFiles(),
  }));

  datasource$ = computed(() => {
    let data = this.uploadsQuery.data() ?? [];

    const { input, start, end, fileType: type } = this.searchForm().value();

    if (type) {
      data = data.filter((item) => item.csvContentType === type);
    }

    if (start && end) {
      data = data.filter((item) => {
        const itemStart = new Date(item.startedAt);
        const itemEnd = new Date(item.endedAt);
        return itemStart <= end && itemEnd >= start;
      });
    }

    if (input) {
      const val = input.toLowerCase();
      data = data.filter(
        (item) =>
          item.name.toLowerCase().includes(val) ||
          item.uploadedBy.toLowerCase().includes(val) ||
          item.id.toLowerCase().includes(val),
      );
    }

    return data;
  });

  constructor() {
    effect(() => {
      const data = this.datasource$();
      const ready = this.viewReady();
      const loaded = this.uploadsQuery.isSuccess();

      this.dataSource.data = data;

      if (ready && loaded && !this.paginationRestored) {
        queueMicrotask(() => this.restorePagination());
      }
    });
  }

  ngAfterViewInit() {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
    this.viewReady.set(true);
  }

  clearFilters() {
    this.searchModel.set({ input: '', start: null, end: null, fileType: null });
  }

  isAllSelected() {
    const numSelected = this.selection.selected.length;
    const numRows = this.dataSource.data.length;
    return numSelected === numRows;
  }

  toggleAllRows() {
    if (this.isAllSelected()) {
      this.selection.clear();
      return;
    }

    this.selection.select(...this.dataSource.data);
  }

  getStatus(id: string) {
    return this.resultStore.getVerificationResult(id)?.status;
  }

  private getStoredPagination(): { pageIndex: number; pageSize: number } {
    const fallback = { pageIndex: 0, pageSize: 5 };

    try {
      const stored = localStorage.getItem(this.paginationStorageKey);
      if (!stored) return fallback;

      const parsed = JSON.parse(stored) as Partial<typeof fallback>;
      const allowedPageSizes = [5, 10, 25, 100];

      if (
        !Number.isInteger(parsed.pageIndex) ||
        (parsed.pageIndex ?? -1) < 0 ||
        !allowedPageSizes.includes(parsed.pageSize ?? 0)
      ) {
        return fallback;
      }

      return {
        pageIndex: parsed.pageIndex!,
        pageSize: parsed.pageSize!,
      };
    } catch {
      return fallback;
    }
  }

  private restorePagination(): void {
    if (this.destroyRef.destroyed || this.paginationRestored) return;

    const { pageIndex, pageSize } = this.paginationModel();
    const lastPageIndex = Math.max(0, Math.ceil(this.dataSource.data.length / pageSize) - 1);

    this.paginator.pageSize = pageSize;
    this.paginator.pageIndex = Math.min(pageIndex, lastPageIndex);
    this.paginationRestored = true;

    this.paginator.page.emit({
      pageIndex: this.paginator.pageIndex,
      pageSize: this.paginator.pageSize,
      length: this.dataSource.data.length,
    });
  }

  protected onPageChange(event: PageEvent): void {
    if (!this.paginationRestored) return;

    const pagination = {
      pageIndex: event.pageIndex,
      pageSize: event.pageSize,
    };

    this.paginationModel.set(pagination);

    try {
      localStorage.setItem(this.paginationStorageKey, JSON.stringify(pagination));
    } catch (error) {
      console.warn('Could not save upload pagination:', error);
    }
  }
}
