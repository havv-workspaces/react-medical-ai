"""Synthetic CT, MR and CR files for the CT viewer's tests. No patient data.

    uv run --no-project --python 3.12 --with pydicom==3.* --with nibabel --with numpy python e2e/ct/make.py

The phantom is 64x64x24 voxels of 4x4x6 mm, first voxel at LPS (-126, -126, -69). Air -1000, body 40, two
"lungs" -800, and a 1000 HU block at columns 12..19, rows 12..19, slices 16..19: around RAS (64, 64, 36), the
patient's right, front and top.
"""

import gzip
import io
import zipfile
from pathlib import Path

import nibabel as nib
import numpy as np
import pydicom
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian

HERE = Path(__file__).parent
FIRST = (-126.0, -126.0, -69.0)
CT_IMAGE, MR_IMAGE, CR_IMAGE = "1.2.840.10008.5.1.4.1.1.2", "1.2.840.10008.5.1.4.1.1.4", "1.2.840.10008.5.1.4.1.1.1"


def phantom():
    """(columns, rows, slices) in HU."""
    x, y = np.meshgrid(np.arange(64), np.arange(64), indexing="ij")
    ellipse = lambda cx, cy, rx, ry: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
    plane = np.full((64, 64), -1000, np.int16)
    plane[ellipse(31.5, 33, 27, 23)] = 40
    plane[ellipse(20, 33, 8, 14) | ellipse(43, 33, 8, 14)] = -800
    volume = np.repeat(plane[:, :, None], 24, axis=2)
    volume[12:20, 12:20, 16:20] = 1000
    return volume


def slice_file(pixels, index, *, modality, sop, series, z, intercept):
    d = Dataset()
    d.file_meta = FileMetaDataset()
    d.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    d.file_meta.MediaStorageSOPClassUID = sop
    d.file_meta.MediaStorageSOPInstanceUID = d.SOPInstanceUID = f"1.2.3.{series}.{index + 1}"
    d.SOPClassUID = sop
    d.Modality = modality
    d.PatientName = d.PatientID = d.SeriesDescription = "SYNTHETIC"
    d.StudyInstanceUID = "1.2.3"
    d.SeriesInstanceUID = f"1.2.3.{series}"
    d.SeriesNumber, d.InstanceNumber = series, index + 1
    d.Rows, d.Columns = pixels.shape[1], pixels.shape[0]
    d.SamplesPerPixel, d.PhotometricInterpretation = 1, "MONOCHROME2"
    d.BitsAllocated, d.BitsStored, d.HighBit, d.PixelRepresentation = 16, 16, 15, 0
    d.RescaleSlope, d.RescaleIntercept = 1, intercept
    d.PixelSpacing = [4, 4]
    d.SliceThickness = 6
    d.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    d.ImagePositionPatient = [FIRST[0], FIRST[1], z]
    d.PixelData = (pixels.T - intercept).astype(np.uint16).tobytes()
    out = io.BytesIO()
    pydicom.dcmwrite(out, d, enforce_file_format=True)
    return out.getvalue()


def series(volume, name, *, modality="CT", sop=CT_IMAGE, number=1, intercept=-1024, skip=()):
    return {
        f"{name}/{k:03d}.dcm": slice_file(volume[:, :, k], k, modality=modality, sop=sop, series=number, z=FIRST[2] + 6 * k, intercept=intercept)
        for k in range(volume.shape[2])
        if k not in skip
    }


def pack(name, files):
    with zipfile.ZipFile(HERE / name, "w") as z:
        for path, data in files.items():
            z.writestr(zipfile.ZipInfo(path, (2020, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED, 9)


def main():
    volume = phantom()
    chest = series(volume, "chest")
    brain = (volume[:, :, 6:18] + 1000).astype(np.int16) // 4
    mr = series(brain, "head", modality="MR", sop=MR_IMAGE, number=2, intercept=0)
    pack("chest.zip", chest)
    pack("two.zip", chest | mr)
    pack("gap.zip", series(volume, "gap", skip=(10, 11)))
    pack("short.zip", series(volume[:, :, :3], "short"))
    pack("xray.zip", series(volume[:, :, :1], "film", modality="CR", sop=CR_IMAGE))
    affine = np.array([[-4, 0, 0, -FIRST[0]], [0, -4, 0, -FIRST[1]], [0, 0, 6, FIRST[2]], [0, 0, 0, 1]], float)
    image = nib.Nifti1Image(volume, affine)
    image.set_sform(affine, code=1)
    image.header.set_xyzt_units("mm")
    (HERE / "chest.nii.gz").write_bytes(gzip.compress(image.to_bytes(), 9, mtime=0))


if __name__ == "__main__":
    main()
