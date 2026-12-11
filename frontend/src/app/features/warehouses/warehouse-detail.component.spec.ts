import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StorageLocation, WarehouseDetail } from '../../core/api/models';
import { WarehouseDetailComponent } from './warehouse-detail.component';

function loc(id: string, code: string, parentId: string | null, path: string): StorageLocation {
  return {
    id,
    warehouseId: 'w1',
    parentId,
    code,
    name: code,
    locationType: 'bin',
    status: 'active',
    path,
    depth: path.split(' / ').length - 1,
  };
}

const WAREHOUSE: WarehouseDetail = {
  id: 'w1',
  code: 'WH-MAIN',
  name: 'Main',
  addressLine1: null,
  city: 'Rotterdam',
  postalCode: null,
  countryCode: 'NL',
  status: 'active',
  createdAt: '',
  updatedAt: '',
  locations: [
    loc('a', 'A', null, 'A'),
    loc('a1', 'A-01', 'a', 'A / A-01'),
    loc('a1x', 'A-01-X', 'a1', 'A / A-01 / A-01-X'),
    loc('ab', 'AB', null, 'AB'),
  ],
};

describe('WarehouseDetailComponent', () => {
  let fixture: ComponentFixture<WarehouseDetailComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WarehouseDetailComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(WarehouseDetailComponent);
    fixture.componentRef.setInput('id', 'w1');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/v1/warehouses/w1').flush(WAREHOUSE);
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('renders the location hierarchy', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('A / A-01 / A-01-X');
  });

  it('offers every active location as parent for a new location', () => {
    fixture.componentInstance.openLocation(null);
    expect(fixture.componentInstance.parentOptions().map((l) => l.id)).toEqual([
      'a',
      'a1',
      'a1x',
      'ab',
    ]);
  });

  it('excludes the location itself and its descendants as possible parents (no cycles)', () => {
    fixture.componentInstance.openLocation(WAREHOUSE.locations[0]);
    expect(fixture.componentInstance.parentOptions().map((l) => l.id)).toEqual(['ab']);
  });

  it('prefills the parent when adding a child location', () => {
    fixture.componentInstance.openLocation(null, WAREHOUSE.locations[1]);
    expect(fixture.componentInstance.locationForm.controls.parentId.value).toBe('a1');
    expect(fixture.componentInstance.locationForm.controls.code.enabled).toBeTrue();
  });
});
